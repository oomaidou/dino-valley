import { chromium } from 'playwright';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html');
const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist'] });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const waitReady = async (page) => {
  await page.waitForFunction(() => window.__dino && window.__dino.game, null, { timeout: 120000 });
  await page.waitForFunction(() => { const l=document.getElementById('loading'); return !l || l.classList.contains('is-hidden'); }, null, { timeout: 30000 });
};

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL, { waitUntil: 'load', timeout: 120000 });
await waitReady(page);
await sleep(900);
await page.screenshot({ path: path.join(ROOT, 'previews/menu.png') });

await page.click('.species-card[data-species=trike]');
await sleep(600);
await page.screenshot({ path: path.join(ROOT, 'previews/menu-trike.png') });

await page.click('.species-card[data-species=trex]');
await page.click('#start-btn');
await page.waitForFunction(() => window.__dino.game.mode === 'playing', null, { timeout: 15000 });
await sleep(2800);
await page.evaluate(() => window.__dino.ui.clearToasts());
await sleep(200);
await page.screenshot({ path: path.join(ROOT, 'previews/gameplay.png') });

// Night scene
await page.evaluate(() => { const g = window.__dino.game; g.elapsed = 58; g.debugAdvance(0.15); window.__dino.ui.clearToasts(); });
await sleep(500);
await page.screenshot({ path: path.join(ROOT, 'previews/night.png') });

// Combat scene, frozen for the shot
const combat = await page.evaluate(() => {
  const d = window.__dino, g = d.game;
  g.elapsed = 12; g.debugAdvance(0.05);
  g.player.hp = g.player.maxHp; g.hunger = 86; g.thirst = 82;
  const p = g.player;
  const rs = g.actors.filter(a => a.role === 'predator' && a.species === 'raptor' && a.alive).slice(0, 3);
  const spots = [[4.2, 0.4], [1.2, -3.6], [-3.1, -2.5]];
  rs.forEach((a, i) => { a.x = p.x + spots[i][0]; a.z = p.z + spots[i][1]; a.target = p; a.cooldown = 0.4; });
  p.aimT = 0; p.yaw = Math.atan2(rs[0].x - p.x, rs[0].z - p.z); p.cooldown = 0; p.attackT = 0;
  g.playerAttack();
  g.debugAdvance(0.1);
  d.world.update(0, g.timeOfDay, { x: p.x, y: 0, z: p.z }, d.camera, g.elapsed);
  d.ui.updateHud(g);
  d.ui.drawOverlay(d.camera, g);
  g.mode = 'paused'; // freeze the frame without showing the pause dialog
  return { hp: g.player.hp, hits: g.stats.hits };
});
await sleep(150);
await page.screenshot({ path: path.join(ROOT, 'previews/combat.png') });
console.log('combat', combat);
await page.evaluate(() => { window.__dino.game.mode = 'playing'; });
await sleep(150);

// Pause dialog
await page.keyboard.press('Escape');
await sleep(450);
await page.screenshot({ path: path.join(ROOT, 'previews/pause.png') });
await page.click('#pause-resume');
await sleep(150);

// Win result
await page.evaluate(() => {
  const g = window.__dino.game;
  g.player.hp = g.player.maxHp; g.hunger = 92; g.thirst = 88;
  g.elapsed = 110 * 3 - 0.22;
  g.debugAdvance(0.35);
});
await sleep(650);
await page.screenshot({ path: path.join(ROOT, 'previews/result.png') });
const outcome = await page.evaluate(() => window.__dino.game.result.outcome);

// Trike gameplay after a fresh start
await page.click('#result-menu');
await sleep(350);
await page.click('.species-card[data-species=trike]');
await page.click('#start-btn');
await page.waitForFunction(() => window.__dino.game.mode === 'playing', null, { timeout: 15000 });
await sleep(2800);
await page.evaluate(() => window.__dino.ui.clearToasts());
await sleep(200);
await page.screenshot({ path: path.join(ROOT, 'previews/gameplay-trike.png') });
console.log('result outcome', outcome);
console.log('desktop errors', errors);
await ctx.close();

// Mobile
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const mp = await mctx.newPage();
const merrors = [];
mp.on('pageerror', e => merrors.push(e.message));
await mp.goto(URL, { waitUntil: 'load', timeout: 120000 });
await waitReady(mp);
await sleep(800);
await mp.screenshot({ path: path.join(ROOT, 'previews/mobile-menu.png') });
await mp.tap('#start-btn');
await mp.waitForFunction(() => window.__dino.game.mode === 'playing', null, { timeout: 15000 });
await sleep(2800);
await mp.evaluate(() => window.__dino.ui.clearToasts());
await sleep(200);
await mp.screenshot({ path: path.join(ROOT, 'previews/mobile-game.png') });
console.log('mobile errors', merrors);
await mctx.close();
await browser.close();
