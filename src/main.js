import * as THREE from 'three';
import { World, heightAt, START_TIME, SPAWN, DAY_LENGTH, SURVIVE_DAYS, clamp } from './world.js';
import { Game } from './game.js';
import { SPECIES, createDinoModel, animateDino } from './dino.js';
import { UI, formatTime } from './ui.js';
import { DinoAudio } from './audio.js';

const BEST_KEY = 'dino-valley-best-v1';
const MUTE_KEY = 'dino-valley-muted-v1';

const $ = (id) => document.getElementById(id);

// ————————————————————————————————————————————————————————————————
//  Boot
// ————————————————————————————————————————————————————————————————

const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.3, 600);

const world = new World(scene, renderer);
const ui = new UI(world);
const audio = new DinoAudio();
const game = new Game(scene, world);
game.audio = audio;

let selectedSpecies = 'trex';
let best = null;
try {
  const raw = localStorage.getItem(BEST_KEY);
  if (raw) {
    const b = JSON.parse(raw);
    if (b && Number.isFinite(b.seconds) && b.seconds > 0) best = b;
  }
} catch { /* storage can be denied on file:// */ }

let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* ignore */ }
audio.muted = muted;
ui.setMuted(muted);

function bestText(b) {
  if (!b) return '尚无记录';
  const d = clamp(Math.floor(b.seconds / DAY_LENGTH) + 1, 1, SURVIVE_DAYS);
  return `第 ${d} 天 · ${formatTime(b.seconds)} · ${b.kills || 0} 次击退`;
}
ui.setBest(bestText(best));

// ————————————————————————————————————————————————————————————————
//  Menu preview diorama
// ————————————————————————————————————————————————————————————————

const previewRoot = new THREE.Group();
previewRoot.name = 'menu-preview';
scene.add(previewRoot);
const previews = {};
const previewFocus = new THREE.Vector3(7.4, 0, 16.5);

function buildPreview(id) {
  const group = new THREE.Group();
  const adult = createDinoModel(id, { variant: 0.55 });
  adult.position.set(7.4, heightAt(7.4, 16.5), 16.5);
  adult.rotation.y = 1.05;
  group.add(adult);
  const babies = [];
  const defs = [
    { x: 3.5, z: 17.8, yaw: 0.38, variant: 0.35 },
    { x: 10.2, z: 18.7, yaw: 0.72, variant: 0.7 },
  ];
  for (const d of defs) {
    const m = createDinoModel(id, { juvenile: true, variant: d.variant });
    m.position.set(d.x, heightAt(d.x, d.z), d.z);
    m.rotation.y = d.yaw;
    group.add(m);
    babies.push(m);
  }
  group.visible = false;
  previewRoot.add(group);
  return { group, adult, babies, models: [adult, ...babies] };
}

previews.trex = buildPreview('trex');
previews.trike = buildPreview('trike');

function showPreview(id) {
  for (const key of Object.keys(previews)) {
    previews[key].group.visible = game.mode === 'menu' && key === id;
  }
}

function animatePreview(dt) {
  for (const key of Object.keys(previews)) {
    const p = previews[key];
    if (!p.group.visible) continue;
    for (const m of p.models) animateDino(m, dt, { speed: 0 });
  }
}

function selectSpecies(id) {
  if (!previews[id] || id === 'hadro' || id === 'raptor') return;
  selectedSpecies = id;
  ui.setSpecies(id);
  showPreview(id);
}
ui.setSpecies(selectedSpecies);

// ————————————————————————————————————————————————————————————————
//  Camera
// ————————————————————————————————————————————————————————————————

const camLook = new THREE.Vector3();
const camTarget = new THREE.Vector3();
const envFocus = new THREE.Vector3();

function cameraRig() {
  const a = camera.aspect;
  if (a < 0.8) return { fov: 60, height: 17.0, back: 23.0 };
  if (a < 1.25) return { fov: 52, height: 15.5, back: 20.0 };
  return { fov: 46, height: 14.2, back: 18.0 };
}

function updateMenuCamera(t) {
  previewFocus.y = heightAt(previewFocus.x, previewFocus.z);
  const sway = Math.sin(t * 0.13) * 0.55;
  camera.position.set(
    previewFocus.x + 3.8 + sway,
    previewFocus.y + 7.6 + Math.sin(t * 0.11) * 0.14,
    previewFocus.z + 15.6
  );
  camera.lookAt(previewFocus.x - 4.4, previewFocus.y + 1.7, previewFocus.z - 2.0);
}

function snapGameCamera() {
  const p = game.player;
  if (!p) return;
  const rig = cameraRig();
  camera.fov = rig.fov;
  camera.updateProjectionMatrix();
  const gy = heightAt(p.x, p.z);
  camera.position.set(p.x, Math.max(gy + rig.height, heightAt(p.x, p.z + rig.back) + 4.0), p.z + rig.back);
  camLook.set(p.x, gy + 2.2, p.z - 2.2);
  camera.lookAt(camLook);
}

function updateGameCamera(dt) {
  const p = game.player;
  if (!p) return;
  const rig = cameraRig();
  const gy = heightAt(p.x, p.z);
  const cz = p.z + rig.back;
  camTarget.set(p.x, Math.max(gy + rig.height, heightAt(p.x, cz) + 4.0), cz);
  camera.position.lerp(camTarget, 1 - Math.exp(-dt * 4.6));
  const k = 1 - Math.exp(-dt * 6.5);
  camLook.x += (p.x - camLook.x) * k;
  camLook.y += (gy + 2.2 - camLook.y) * k;
  camLook.z += (p.z - 2.2 - camLook.z) * k;
  if (game.shake > 0.001) {
    const s = game.shake;
    const tt = performance.now();
    camera.position.x += Math.sin(tt * 0.11) * s * 0.42;
    camera.position.y += Math.sin(tt * 0.14 + 2) * s * 0.28;
    camera.position.z += Math.cos(tt * 0.09) * s * 0.32;
  }
  camera.lookAt(camLook);
}

// ————————————————————————————————————————————————————————————————
//  Input
// ————————————————————————————————————————————————————————————————

const keys = new Set();
let pointerAttack = false;
let touchAttack = false;
let touchSprint = false;
let touchInteract = false;
let tutorialTimer = 0;
let lastFrame = performance.now();
let menuClock = 0;

const joy = { active: false, id: null, x: 0, y: 0 };
const joystickEl = $('joystick');
const stickEl = $('joy-stick');

function clearInputs() {
  keys.clear();
  pointerAttack = false;
  touchAttack = false;
  touchSprint = false;
  touchInteract = false;
  joy.active = false; joy.id = null; joy.x = 0; joy.y = 0;
  if (stickEl) stickEl.style.transform = 'translate(0px, 0px)';
  for (const el of document.querySelectorAll('.touch-btn.is-held')) el.classList.remove('is-held');
  game.input.mx = 0; game.input.mz = 0;
  game.input.sprint = false; game.input.attack = false; game.input.interact = false;
  game.pendingAttack = false; game.pendingInteract = false;
}

function updateInputState() {
  if (game.mode !== 'playing') return;
  let mx = 0, mz = 0;
  if (joy.active) {
    mx = joy.x; mz = joy.y;
  } else {
    if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
  }
  if (Math.hypot(mx, mz) > 1) { const l = Math.hypot(mx, mz); mx /= l; mz /= l; }
  game.input.mx = mx;
  game.input.mz = mz;
  game.input.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || touchSprint;
  game.input.attack = keys.has('Space') || pointerAttack || touchAttack;
  game.input.interact = keys.has('KeyE') || touchInteract;
}

function onKeyDown(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  audio.ensure();
  keys.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();

  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (game.mode === 'playing') pauseGame();
    else if (game.mode === 'paused') resumeGame();
    else if (game.mode === 'ended' && e.code === 'Escape') goMenu();
    return;
  }
  if (game.mode === 'playing') {
    if (!e.repeat) {
      if (e.code === 'Space') game.queueAttack();
      if (e.code === 'KeyE') game.queueInteract();
    }
    return;
  }
  if (game.mode === 'menu') {
    if (e.code === 'Digit1') selectSpecies('trex');
    else if (e.code === 'Digit2') selectSpecies('trike');
    else if (e.code === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) { e.preventDefault(); startGame(); }
    return;
  }
  if (game.mode === 'paused') {
    if (e.code === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) { e.preventDefault(); resumeGame(); }
    return;
  }
  if (game.mode === 'ended') {
    if (e.code === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) { e.preventDefault(); startGame(game.species); }
  }
}

function onKeyUp(e) {
  keys.delete(e.code);
}

const raycaster = new THREE.Raycaster();
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const aimHit = new THREE.Vector3();
const aimNdc = new THREE.Vector2();

function updateAimFromPointer(e) {
  if (game.mode !== 'playing' || !game.player) return;
  const rect = canvas.getBoundingClientRect();
  aimNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  aimNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(aimNdc, camera);
  aimPlane.constant = -heightAt(game.player.x, game.player.z);
  const hit = raycaster.ray.intersectPlane(aimPlane, aimHit);
  if (hit) game.aimAt(aimHit.x, aimHit.z);
}

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  updateAimFromPointer(e);
});
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' || e.button !== 0) return;
  if (game.mode !== 'playing') return;
  e.preventDefault();
  updateAimFromPointer(e);
  pointerAttack = true;
  game.queueAttack();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});
window.addEventListener('pointerup', () => { pointerAttack = false; });
window.addEventListener('pointercancel', () => { pointerAttack = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// Touch joystick
function joyUpdate(e) {
  const r = joystickEl.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let dx = e.clientX - cx, dy = e.clientY - cy;
  const max = r.width * 0.34;
  const len = Math.hypot(dx, dy);
  if (len > max) { dx = dx / len * max; dy = dy / len * max; }
  joy.x = dx / max; joy.y = dy / max;
  stickEl.style.transform = `translate(${dx}px, ${dy}px)`;
}
joystickEl.addEventListener('pointerdown', (e) => {
  if (game.mode !== 'playing') return;
  e.preventDefault();
  joy.active = true; joy.id = e.pointerId;
  try { joystickEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  joyUpdate(e);
});
joystickEl.addEventListener('pointermove', (e) => {
  if (!joy.active || e.pointerId !== joy.id) return;
  e.preventDefault();
  joyUpdate(e);
});
function joyEnd(e) {
  if (!joy.active || (e && e.pointerId !== joy.id)) return;
  joy.active = false; joy.id = null; joy.x = 0; joy.y = 0;
  stickEl.style.transform = 'translate(0px, 0px)';
}
joystickEl.addEventListener('pointerup', joyEnd);
joystickEl.addEventListener('pointercancel', joyEnd);
joystickEl.addEventListener('lostpointercapture', joyEnd);

function bindHoldButton(id, onDown, onUp) {
  const el = $(id);
  el.addEventListener('pointerdown', (e) => {
    if (game.mode !== 'playing') return;
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    el.classList.add('is-held');
    onDown();
  });
  const up = () => { el.classList.remove('is-held'); if (onUp) onUp(); };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
}

function assistTouchAim() {
  if (!game.player) return;
  let best = null, bestD = 7.2;
  for (const a of game.actors) {
    if (!a.alive || a.role === 'player' || a.role === 'juvenile') continue;
    if (a.role === 'prey' && game.cfg.diet !== 'carnivore') continue;
    const d = Math.hypot(a.x - game.player.x, a.z - game.player.z);
    if (d < bestD) { bestD = d; best = a; }
  }
  if (best) { game.aimAt(best.x, best.z); game.aimT = 0.65; }
}

bindHoldButton('btn-attack', () => { touchAttack = true; assistTouchAim(); game.queueAttack(); }, () => { touchAttack = false; });
bindHoldButton('btn-sprint', () => { touchSprint = true; }, () => { touchSprint = false; });
bindHoldButton('btn-interact', () => { touchInteract = true; game.queueInteract(); }, () => { touchInteract = false; });

if (window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 || 'ontouchstart' in window) {
  document.body.classList.add('is-touch');
}

// ————————————————————————————————————————————————————————————————
//  Screens & game flow
// ————————————————————————————————————————————————————————————————

function showTutorial(species) {
  clearTimeout(tutorialTimer);
  const sp = SPECIES[species];
  ui.toast('三天生存 · 带好两只幼崽，别让它们落单。', 'info', 3000);
  tutorialTimer = setTimeout(() => {
    if (game.mode !== 'playing') return;
    ui.toast(sp.diet === 'carnivore'
      ? '肉食：追逐副栉龙，靠近猎物按 E 撕食 · 湖岸按 E 饮水'
      : '植食：靠近灌木按 E 吃叶 · 湖岸按 E 饮水 · 空格用角冲撞', 'info', 4300);
  }, 2600);
}

function startGame(species = selectedSpecies) {
  if (!SPECIES[species] || !['trex', 'trike'].includes(species)) species = 'trex';
  clearTimeout(tutorialTimer);
  clearInputs();
  ui.clearToasts();
  selectedSpecies = species;
  ui.setSpecies(species);
  audio.ensure();
  game.start(species);
  for (const key of Object.keys(previews)) previews[key].group.visible = false;
  snapGameCamera();
  ui.screen('game');
  ui.setDamage(0);
  lastFrame = performance.now();
  showTutorial(species);
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

function pauseGame() {
  if (game.mode !== 'playing') return;
  game.mode = 'paused';
  clearTimeout(tutorialTimer);
  clearInputs();
  ui.screen('pause');
  const btn = $('pause-resume');
  if (btn) setTimeout(() => btn.focus({ preventScroll: true }), 30);
}

function resumeGame() {
  if (game.mode !== 'paused') return;
  game.mode = 'playing';
  clearInputs();
  ui.screen('game');
  lastFrame = performance.now();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

function goMenu() {
  clearTimeout(tutorialTimer);
  clearInputs();
  ui.clearToasts();
  game.mode = 'menu';
  game.clearActors();
  game.clearParticles();
  game.floaters.length = 0;
  game.player = null;
  world.resetBushes();
  camera.fov = 38;
  camera.updateProjectionMatrix();
  ui.screen('menu');
  ui.setDamage(0);
  ui.drawOverlay(camera, game);
  ui.setBest(bestText(best));
  ui.setSpecies(selectedSpecies);
  showPreview(selectedSpecies);
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
}

function onGameEnd(result) {
  clearTimeout(tutorialTimer);
  clearInputs();
  let isNewBest = false;
  if (!best || result.elapsed > best.seconds) {
    isNewBest = true;
    best = {
      seconds: Math.round(result.elapsed * 10) / 10,
      day: result.day, kills: result.kills, species: result.species,
    };
    try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch { /* ignore */ }
  }
  ui.setBest(bestText(best));
  ui.showResult(result, { bestText: bestText(best), isNewBest });
  ui.setDamage(0);
  ui.drawOverlay(camera, game);
  ui.screen('result');
  const btn = $('result-again');
  if (btn) setTimeout(() => btn.focus({ preventScroll: true }), 30);
}

game.onNotify = (text, tone = 'info') => {
  ui.toast(text, tone, tone === 'banner' ? 3600 : tone === 'danger' ? 3200 : 2900);
};
game.onEnd = (result) => onGameEnd(result);

// ————————————————————————————————————————————————————————————————
//  DOM events
// ————————————————————————————————————————————————————————————————

for (const card of ui.el.speciesCards) {
  card.addEventListener('click', () => {
    if (game.mode === 'menu') selectSpecies(card.dataset.species);
  });
}
$('start-btn').addEventListener('click', () => startGame());
$('btn-pause').addEventListener('click', () => pauseGame());
$('pause-resume').addEventListener('click', () => resumeGame());
$('pause-restart').addEventListener('click', () => startGame(game.species));
$('pause-menu').addEventListener('click', () => goMenu());
$('result-again').addEventListener('click', () => startGame(game.species));
$('result-menu').addEventListener('click', () => goMenu());
$('prompt').addEventListener('click', () => { if (game.mode === 'playing') game.queueInteract(); });

function toggleSound() {
  audio.ensure();
  const m = audio.toggleMuted();
  ui.setMuted(m);
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* ignore */ }
}
$('menu-sound').addEventListener('click', toggleSound);
$('btn-sound').addEventListener('click', toggleSound);

document.addEventListener('click', (e) => {
  const btn = e.target && e.target.closest && e.target.closest('button');
  if (btn) { audio.ensure(); audio.uiClick(); }
});

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', () => {
  clearInputs();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.mode === 'playing') pauseGame();
});

function resize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.fov = game.mode === 'menu' ? 38 : cameraRig().fov;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  ui.resize();
}
window.addEventListener('resize', resize);

// ————————————————————————————————————————————————————————————————
//  Main loop
// ————————————————————————————————————————————————————————————————

let firstFrame = true;

function updateDamageOverlay(now) {
  let d = game.hurtFlash * 0.74;
  if (game.player && game.player.hp < 34) {
    const k = (34 - game.player.hp) / 34;
    d = Math.max(d, k * 0.26 * (0.7 + 0.3 * Math.sin(now * 0.006)));
  }
  ui.setDamage(d);
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (!Number.isFinite(dt) || dt < 0) dt = 0;
  dt = Math.min(dt, 0.05);

  if (game.mode === 'playing') {
    updateInputState();
    game.update(dt);
    if (game.mode === 'playing') {
      updateGameCamera(dt);
      const p = game.player;
      envFocus.set(p.x, heightAt(p.x, p.z), p.z);
      world.update(dt, game.timeOfDay, envFocus, camera, game.elapsed);
      ui.updateHud(game);
      ui.drawOverlay(camera, game);
      updateDamageOverlay(now);
      audio.updateAmbient(dt, game.isNight);
    }
  } else if (game.mode === 'paused') {
    // frozen world, overlay dialog on top
  } else if (game.mode === 'menu') {
    menuClock += dt;
    updateMenuCamera(menuClock);
    envFocus.copy(previewFocus);
    world.update(dt, START_TIME, envFocus, camera, menuClock);
    animatePreview(dt);
  }

  renderer.render(scene, camera);

  if (firstFrame) {
    firstFrame = false;
    requestAnimationFrame(() => ui.hideLoading());
  }
}

// initial state
ui.screen('menu');
showPreview(selectedSpecies);
updateMenuCamera(0);
world.setLightForTime(START_TIME, previewFocus, camera, 0);
renderer.render(scene, camera);
requestAnimationFrame(frame);

// ————————————————————————————————————————————————————————————————
//  Debug / test hooks
// ————————————————————————————————————————————————————————————————

window.__game = game;
window.__world = world;
window.__dino = {
  game, world, ui, audio, renderer, camera, scene, previews,
  startGame, pauseGame, resumeGame, goMenu, selectSpecies, onGameEnd,
  getBest: () => best,
  DOM: { canvas },
};
