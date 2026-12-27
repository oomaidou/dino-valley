import * as THREE from 'three';
import { SPECIES } from './dino.js';
import { heightAt, WATER_LEVEL, DAY_LENGTH, SURVIVE_DAYS, clamp, lerp, TAU } from './world.js';

const $ = (id) => document.getElementById(id);

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function phaseName(t) {
  if (t < 0.23 || t >= 0.96) return '深夜';
  if (t < 0.33) return '清晨';
  if (t < 0.47) return '上午';
  if (t < 0.6) return '正午';
  if (t < 0.73) return '午后';
  if (t < 0.83) return '黄昏';
  return '夜晚';
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function setText(el, value) {
  if (el && el._dvText !== value) { el.textContent = value; el._dvText = value; }
}

function setBar(el, frac) {
  const value = `${(clamp(frac, 0, 1) * 100).toFixed(1)}%`;
  if (el && el._dvWidth !== value) { el.style.width = value; el._dvWidth = value; }
}

export class UI {
  constructor(world) {
    this.world = world;
    this.vw = window.innerWidth;
    this.vh = window.innerHeight;
    this.dpr = 1;
    this._promptKey = '';
    this._timers = new Set();
    this.v3 = new THREE.Vector3();

    this.el = {
      menu: $('menu'), hud: $('hud'), pause: $('pause'), result: $('result'), loading: $('loading'),
      hudSpecies: $('hud-species'), hudMark: $('hud-mark'), hudDiet: $('hud-diet'),
      hudDay: $('hud-day'), hudClock: $('hud-clock'), hudPhase: $('hud-phase'),
      hudSpeciesSmall: $('hud-species-small'), hudDietSmall: $('hud-diet-small'),
      familyCount: $('family-count'), familyPips: [...document.querySelectorAll('.family-pip')],
      dayPips: [...document.querySelectorAll('.day-pip')],
      valHealth: $('val-health'), valHunger: $('val-hunger'), valThirst: $('val-thirst'), valStamina: $('val-stamina'),
      barHealth: $('bar-health'), barHunger: $('bar-hunger'), barThirst: $('bar-thirst'), barStamina: $('bar-stamina'),
      vitalHealth: $('vital-health'), vitalHunger: $('vital-hunger'), vitalThirst: $('vital-thirst'), vitalStamina: $('vital-stamina'),
      prompt: $('prompt'), promptLabel: $('prompt-label'), promptGain: $('prompt-gain'), promptHint: $('prompt-hint'),
      toasts: $('toasts'), minimap: $('minimap'), fx: $('fx'), damage: $('damage'),
      resultKicker: $('result-kicker'), resultTitle: $('result-title'), resultReason: $('result-reason'),
      resultSpecies: $('result-species'), resultNewBest: $('result-newbest'), resultBest: $('result-best'),
      resTime: $('res-time'), resDay: $('res-day'), resKills: $('res-kills'), resFamily: $('res-family'),
      resMeals: $('res-meals'), resDistance: $('res-distance'),
      bestRun: $('best-run'),
      speciesCards: [...document.querySelectorAll('.species-card')],
      soundBtns: [...document.querySelectorAll('.sound-btn')],
    };
    this.fxCtx = this.el.fx.getContext('2d');
    this.mapCtx = this.el.minimap.getContext('2d');
    this.mapBase = this.buildMinimapBase();
    this.resize();
  }

  // ---------- screen management ----------

  screen(name) {
    document.body.dataset.screen = name;
    this.el.menu.classList.toggle('hidden', name !== 'menu');
    this.el.hud.classList.toggle('hidden', !(name === 'game' || name === 'pause'));
    this.el.pause.classList.toggle('hidden', name !== 'pause');
    this.el.result.classList.toggle('hidden', name !== 'result');
  }

  hideLoading() {
    this.el.loading.classList.add('is-hidden');
    setTimeout(() => this.el.loading.remove(), 700);
  }

  setSpecies(species) {
    for (const card of this.el.speciesCards) {
      const on = card.dataset.species === species;
      card.classList.toggle('is-active', on);
      card.setAttribute('aria-checked', String(on));
    }
  }

  setBest(text) {
    setText(this.el.bestRun, text);
  }

  setMuted(muted) {
    for (const btn of this.el.soundBtns) {
      btn.dataset.muted = String(muted);
      btn.setAttribute('aria-pressed', String(muted));
      const label = btn.querySelector('.sound-label');
      if (label) label.textContent = muted ? '声音 关' : '声音 开';
    }
  }

  // ---------- toast ----------

  toast(text, tone = 'info', duration = 2800) {
    const el = document.createElement('div');
    el.className = `toast toast--${tone}`;
    el.textContent = text;
    this.el.toasts.appendChild(el);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstElementChild.remove();
    const t1 = setTimeout(() => {
      el.classList.add('is-out');
      const t2 = setTimeout(() => el.remove(), 330);
      this._timers.add(t2);
    }, duration);
    this._timers.add(t1);
  }

  clearToasts() {
    for (const t of this._timers) clearTimeout(t);
    this._timers.clear();
    this.el.toasts.replaceChildren();
    this._promptKey = '';
  }

  // ---------- minimap ----------

  buildMinimapBase() {
    const S = 180;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const data = img.data;
    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        const wx = ((px + 0.5) / S) * 140 - 70;
        const wz = ((py + 0.5) / S) * 140 - 70;
        const h = heightAt(wx, wz);
        let r, g, b;
        if (h < WATER_LEVEL + 0.03) {
          const t = clamp((WATER_LEVEL - h) / 3.3, 0, 1);
          r = lerp(107, 29, t); g = lerp(180, 79, t); b = lerp(196, 100, t);
        } else if (h < WATER_LEVEL + 0.62) {
          r = 179; g = 162; b = 119;
        } else if (h > 9) {
          const t = clamp((h - 9) / 13, 0, 1);
          r = lerp(102, 168, t); g = lerp(103, 170, t); b = lerp(86, 157, t);
        } else {
          const n = clamp(0.5 + 0.28 * Math.sin(wx * 0.21 + wz * 0.17) + 0.22 * Math.sin(wx * 0.09 - wz * 0.31), 0, 1);
          r = lerp(62, 112, n); g = lerp(91, 133, n); b = lerp(48, 65, n);
          if (h > 3.6) {
            const k = clamp((h - 3.6) / 4.5, 0, 1) * 0.65;
            r = lerp(r, 113, k); g = lerp(g, 113, k); b = lerp(b, 96, k);
          }
        }
        // faint north-west light, so the map reads as a terrain rather than noise
        const light = 1 + (0.05 * (1 - py / S) + 0.03 * (1 - px / S));
        const i = (py * S + px) * 4;
        data[i] = clamp(Math.round(r * light), 0, 255);
        data[i + 1] = clamp(Math.round(g * light), 0, 255);
        data[i + 2] = clamp(Math.round(b * light), 0, 255);
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  drawMinimap(game) {
    if (!game.player) return;
    const ctx = this.mapCtx;
    const S = 176;
    const c = S / 2;
    const rr = c - 2;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, rr, 0, TAU);
    ctx.clip();
    ctx.drawImage(this.mapBase, 0, 0, S, S);
    // soft vignette
    const grad = ctx.createRadialGradient(c, c, rr * 0.45, c, c, rr);
    grad.addColorStop(0, 'rgba(4,10,7,0)');
    grad.addColorStop(1, 'rgba(4,10,7,.5)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    const k = S / 140;
    const X = (wx) => c + wx * k;
    const Y = (wz) => c + wz * k;

    for (const a of game.actors) {
      if (!a.alive || a.role === 'player') continue;
      if (a.role === 'prey') {
        ctx.fillStyle = '#e4d59a';
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.z), 1.8, 0, TAU); ctx.fill();
      } else if (a.role === 'juvenile') {
        ctx.fillStyle = '#d5ef91';
        ctx.strokeStyle = 'rgba(5,12,8,.8)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.z), 2.5, 0, TAU); ctx.fill(); ctx.stroke();
      } else if (a.role === 'predator') {
        const rad = a.boss ? 4.6 : 3;
        if (a.boss) {
          ctx.strokeStyle = 'rgba(255,107,84,.55)';
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(X(a.x), Y(a.z), rad + 3.6, 0, TAU); ctx.stroke();
        }
        ctx.fillStyle = '#ff6c55';
        ctx.strokeStyle = 'rgba(5,12,8,.85)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.z), rad, 0, TAU); ctx.fill(); ctx.stroke();
      }
    }

    // Herbivores get a little help finding grazing bushes.
    if (game.species === 'trike') {
      for (const b of game.world.bushes) {
        if (b.remaining <= 0) continue;
        ctx.fillStyle = 'rgba(189, 226, 111, .9)';
        ctx.strokeStyle = 'rgba(5, 12, 8, .75)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(X(b.x), Y(b.z), 2.1, 0, TAU); ctx.fill(); ctx.stroke();
      }
    }

    // Player arrow: the map is north-up, so rotate the triangle away from +Z.
    const px = X(game.player.x), py = Y(game.player.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI - game.player.yaw);
    ctx.beginPath();
    ctx.moveTo(0, -6.2);
    ctx.lineTo(4.4, 4.5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.4, 4.5);
    ctx.closePath();
    ctx.fillStyle = '#fff0c2';
    ctx.strokeStyle = 'rgba(5,12,8,.9)';
    ctx.lineWidth = 1.4;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  // ---------- world-space overlay (health bars / floating numbers) ----------

  project(camera, x, y, z) {
    this.v3.set(x, y, z).project(camera);
    if (this.v3.z < -1 || this.v3.z > 1) return null;
    return [(this.v3.x * 0.5 + 0.5) * this.vw, (-this.v3.y * 0.5 + 0.5) * this.vh];
  }

  drawOverlay(camera, game) {
    const ctx = this.fxCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.el.fx.width, this.el.fx.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!game.player || game.mode === 'menu' || game.mode === 'ended') return;

    const p = game.player;
    for (const a of game.actors) {
      if (!a.alive || a.role === 'prey' || a.role === 'player') continue;
      const distP = Math.hypot(a.x - p.x, a.z - p.z);
      let show = false;
      if (a.role === 'juvenile') show = true;
      else if (a.role === 'predator') show = !!a.target || distP < 22 || (a.boss && distP < 36);
      if (!show) continue;
      const pos = this.project(camera, a.x, heightAt(a.x, a.z) + a.height + 0.6, a.z);
      if (!pos) continue;
      const [sx, sy] = pos;
      if (sx < -90 || sx > this.vw + 90 || sy < -60 || sy > this.vh + 60) continue;
      const w = a.boss ? 106 : a.role === 'juvenile' ? 50 : 56;
      const h = a.boss ? 5 : 4;
      const left = sx - w / 2, top = sy - 2;
      ctx.fillStyle = 'rgba(4, 9, 6, 0.72)';
      roundRect(ctx, left - 2, top - 2, w + 4, h + 4, 4);
      ctx.fill();
      ctx.fillStyle = a.role === 'juvenile' ? '#c9e68a' : '#ff7058';
      const frac = clamp(a.hp / a.maxHp, 0, 1);
      roundRect(ctx, left, top, Math.max(0.01, w * frac), h, 2.5);
      ctx.fill();
      // A crowd of raptors gets too noisy if every one repeats its name;
      // their bars are enough. Boss & cubs keep their labels.
      if (a.role === 'juvenile' || a.boss) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.lineJoin = 'round';
        ctx.font = `600 ${a.boss ? 11.5 : 10}px "PingFang SC", "Avenir Next", "Helvetica Neue", sans-serif`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4, 9, 6, 0.8)';
        ctx.strokeText(a.name, sx, top - 6);
        ctx.fillStyle = a.role === 'juvenile' ? '#e4f3b4' : '#ffd0c2';
        ctx.fillText(a.name, sx, top - 6);
      }
    }

    for (const f of game.floaters) {
      const pos = this.project(camera, f.x, f.y, f.z);
      if (!pos) continue;
      const [sx, sy] = pos;
      if (sx < -60 || sx > this.vw + 60 || sy < -40 || sy > this.vh + 40) continue;
      const alpha = clamp(f.life / f.maxLife * 1.7, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.font = `700 ${f.size || 16}px "PingFang SC", "Avenir Next", "Helvetica Neue", sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(4, 9, 6, 0.82)';
      ctx.strokeText(f.text, sx, sy);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, sx, sy);
      ctx.globalAlpha = 1;
    }
    ctx.textBaseline = 'alphabetic';
  }

  // ---------- HUD ----------

  updateHud(game) {
    if (!game.player) return;
    const p = game.player;
    const el = this.el;
    const sp = SPECIES[game.species];
    const diet = sp.diet === 'carnivore' ? '肉食' : '植食';
    el.hud.dataset.diet = sp.diet;
    el.hud.dataset.night = game.isNight ? '1' : '0';
    setText(el.hudSpecies, sp.name);
    setText(el.hudMark, sp.mark);
    setText(el.hudDiet, diet);
    setText(el.hudSpeciesSmall, sp.name);
    setText(el.hudDietSmall, `${diet} · 成年`);

    const hourF = game.timeOfDay * 24;
    const hh = String(Math.floor(hourF) % 24).padStart(2, '0');
    const mm = String(Math.floor((hourF % 1) * 60)).padStart(2, '0');
    setText(el.hudClock, `${hh}:${mm}`);
    setText(el.hudPhase, phaseName(game.timeOfDay));
    setText(el.hudDay, `第 ${game.day} / ${SURVIVE_DAYS} 天`);

    const completed = game.mode === 'ended' && game.result && game.result.outcome === 'won'
      ? SURVIVE_DAYS : Math.floor(game.elapsed / DAY_LENGTH);
    el.dayPips.forEach((pip, i) => {
      pip.classList.toggle('is-done', i < completed);
      pip.classList.toggle('is-current', i === Math.min(game.day - 1, SURVIVE_DAYS - 1) && i >= completed);
    });

    const aliveJ = game.juveniles.filter((j) => j.alive).length;
    setText(el.familyCount, String(aliveJ));
    el.familyPips.forEach((pip, i) => {
      const j = game.juveniles[i];
      pip.classList.toggle('is-lost', !j || !j.alive);
    });

    const hpF = p.hp / p.maxHp;
    setBar(el.barHealth, hpF);
    setBar(el.barHunger, game.hunger / 100);
    setBar(el.barThirst, game.thirst / 100);
    setBar(el.barStamina, game.stamina / 100);
    setText(el.valHealth, String(Math.ceil(p.hp)));
    setText(el.valHunger, String(Math.round(game.hunger)));
    setText(el.valThirst, String(Math.round(game.thirst)));
    setText(el.valStamina, String(Math.round(game.stamina)));
    el.vitalHealth.classList.toggle('is-low', hpF < 0.28);
    el.vitalHunger.classList.toggle('is-low', game.hunger < 22);
    el.vitalThirst.classList.toggle('is-low', game.thirst < 22);
    el.vitalStamina.classList.toggle('is-low', game.stamina < 14 && game.exhausted);
    el.hud.classList.toggle('is-low', hpF < 0.28);

    const it = game.mode === 'playing' ? game.getInteractable() : null;
    const promptKey = it ? `${it.type}|${it.label}|${it.gain}|${it.hint || ''}` : '';
    if (promptKey !== this._promptKey) {
      this._promptKey = promptKey;
      el.prompt.classList.toggle('hidden', !it);
      if (it) {
        el.prompt.dataset.type = it.type;
        el.promptLabel.textContent = it.label;
        el.promptGain.textContent = it.gain;
        el.promptHint.textContent = it.hint || '';
      }
    }

    this.drawMinimap(game);
  }

  setDamage(amount) {
    this.el.damage.style.opacity = String(clamp(amount, 0, 1));
  }

  // ---------- result ----------

  showResult(result, { bestText = '', isNewBest = false } = {}) {
    const won = result.outcome === 'won';
    const el = this.el;
    el.result.dataset.outcome = result.outcome;
    setText(el.resultKicker, won ? 'SURVIVAL COMPLETE / 生还' : 'EXTINCT / 山谷寂静');
    setText(el.resultTitle, won ? '你守住了这片山谷' : '山谷归于沉默');
    setText(el.resultReason, won
      ? '三天的风霜过去，晨光再次照亮了山谷。你和幼崽都活了下来。'
      : (result.reasonText || '这片山谷从不承诺明天。'));
    const sp = SPECIES[result.species];
    setText(el.resultSpecies, `${sp.name} / ${sp.en}`);
    setText(el.resTime, formatTime(result.elapsed));
    setText(el.resDay, String(result.day));
    setText(el.resKills, String(result.kills));
    setText(el.resFamily, `${result.juvenilesAlive} / ${result.juvenilesTotal}`);
    setText(el.resMeals, String(result.meals));
    setText(el.resDistance, String(result.distance));
    setText(el.resultBest, bestText ? `最佳记录 · ${bestText}` : '');
    el.resultNewBest.classList.toggle('hidden', !isNewBest);
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.vw = window.innerWidth;
    this.vh = window.innerHeight;
    this.el.fx.width = Math.round(this.vw * this.dpr);
    this.el.fx.height = Math.round(this.vh * this.dpr);
    this.fxCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }
}
