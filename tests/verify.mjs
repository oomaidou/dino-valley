import { chromium } from 'playwright';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html');
const launchArgs = ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist'];

let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' · ' + extra : ''}`);
  if (!ok) failures++;
};

const browser = await chromium.launch({ args: launchArgs });
try {
  // ——————————————————————————————————————————————————————————————
  //  Desktop
  // ——————————————————————————————————————————————————————————————
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  const ready = async () => {
    await page.waitForFunction(() => window.__dino && window.__dino.game, null, { timeout: 120000 });
    await page.waitForFunction(() => {
      const l = document.getElementById('loading');
      return !l || l.classList.contains('is-hidden');
    }, null, { timeout: 30000 });
  };
  const snapshot = () => page.evaluate(() => window.__dino.game.getSnapshot());

  await page.goto(URL, { waitUntil: 'load', timeout: 120000 });
  await ready();

  check('主菜单加载', await page.evaluate(() => {
    return window.__dino.game.mode === 'menu'
      && !document.getElementById('menu').classList.contains('hidden')
      && document.getElementById('hud').classList.contains('hidden')
      && document.querySelectorAll('.species-card').length === 2
      && window.__dino.renderer.info.render.calls > 50;
  }), 'WebGL scene + 2 species cards');
  check('1440×900 菜单不溢出', await page.evaluate(() => {
    const menu = document.getElementById('menu');
    const foot = document.querySelector('.menu-foot').getBoundingClientRect();
    const copy = document.querySelector('.menu-copy').getBoundingClientRect();
    return menu.scrollHeight <= menu.clientHeight + 1 && copy.bottom < foot.top;
  }));

  await page.click('.species-card[data-species=trike]');
  await page.waitForTimeout(120);
  check('三角龙卡片选中并预览', await page.evaluate(() => {
    const d = window.__dino;
    return document.querySelector('.species-card[data-species=trike]').classList.contains('is-active')
      && d.previews.trike.group.visible && !d.previews.trex.group.visible;
  }));

  await page.click('#start-btn');
  await page.waitForFunction(() => window.__dino.game.mode === 'playing', null, { timeout: 15000 });
  await page.waitForTimeout(350);
  let s = await snapshot();
  check('开始三角龙生存', s.species === 'trike' && s.mode === 'playing' && s.hp === 125
    && s.maxHp === 125 && s.juvenilesAlive === 2 && s.preyAlive === 10 && s.predatorsAlive === 7,
    `hp ${s.hp}/${s.maxHp}, actors ${s.preyAlive + s.predatorsAlive + 3}`);
  check('HUD 显示', await page.evaluate(() => {
    return !document.getElementById('hud').classList.contains('hidden')
      && document.getElementById('menu').classList.contains('hidden')
      && document.getElementById('hud-species').textContent === '三角龙'
      && document.getElementById('hud').dataset.diet === 'herbivore';
  }));

  // A 1280×720 laptop should not let the bottom-left hints collide with the vitals card.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(160);
  check('1280×720 HUD 不重叠', await page.evaluate(() => {
    const help = document.querySelector('.hud-help');
    const card = document.querySelector('.hud-card').getBoundingClientRect();
    const helped = getComputedStyle(help).display !== 'none';
    if (!helped) return true;
    const hr = help.getBoundingClientRect();
    return hr.right < card.left || hr.bottom < card.top || hr.top > card.bottom;
  }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(160);

  // movement via real keyboard events
  let before = await snapshot();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(520);
  await page.keyboard.up('KeyW');
  let after = await snapshot();
  check('WASD 键盘移动', after.player.z < before.player.z - 1.2 && after.distance > 1,
    `z ${before.player.z} → ${after.player.z}`);
  const staminaBefore = after.stamina;
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(520);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  after = await snapshot();
  check('Shift 冲刺消耗体力', after.stamina < staminaBefore - 3, `${staminaBefore} → ${after.stamina}`);

  // Herbivore eats a bush with E
  const promptBush = await page.evaluate(() => {
    const d = window.__dino, g = d.game;
    const b = g.world.bushes.find((b) => b.remaining > 0 && d.world.waterDistance(b.x, b.z) > 8);
    if (!b) return null;
    g.debugTeleport(b.x + 2.5, b.z + 0.3);
    g.hunger = 20; g.thirst = 80; g.interactCooldown = 0; g.aimT = 0;
    return { id: b.id, x: b.x, z: b.z };
  });
  await page.waitForTimeout(120);
  const promptText = await page.locator('#prompt-label').textContent();
  const promptVisible = await page.locator('#prompt').isVisible();
  check('靠近灌木出现进食提示', !!promptBush && promptVisible && promptText === '吃嫩叶', promptText);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(160);
  s = await snapshot();
  check('三角龙吃叶恢复饱食', s.hunger > 42 && s.meals >= 1, `hunger ${s.hunger}, meals ${s.meals}`);

  // Drink at the lake shore with E
  const shore = await page.evaluate(() => {
    const d = window.__dino, g = d.game;
    let spot = null;
    for (let i = 0; i < 720 && !spot; i++) {
      const ang = i / 720 * Math.PI * 2;
      const r = d.world.shoreRadius(ang) + 0.8;
      const x = -22 + Math.cos(ang) * r, z = -12 + Math.sin(ang) * r;
      if (g.standable(x, z, 0, false) && d.world.waterDistance(x, z) <= 4.25) spot = { x, z };
    }
    if (!spot) return null;
    g.debugTeleport(spot.x, spot.z);
    g.thirst = 15; g.hunger = 80; g.interactCooldown = 0; g.aimT = 0;
    return spot;
  });
  await page.waitForTimeout(120);
  check('湖岸出现饮水提示', !!shore && await page.locator('#prompt').isVisible()
    && (await page.locator('#prompt-label').textContent()) === '饮水');
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(160);
  s = await snapshot();
  check('饮水恢复水分', s.thirst > 50 && s.drinks >= 1, `thirst ${s.thirst}, drinks ${s.drinks}`);

  // Predator bite
  const bite = await page.evaluate(() => {
    const g = window.__dino.game;
    g.debugTeleport(8, 20);
    g.hunger = 80; g.thirst = 80;
    g.player.hp = g.player.maxHp;
    const r = g.actors.find((a) => a.role === 'predator' && a.species === 'raptor' && a.alive);
    r.x = g.player.x + 1.8; r.z = g.player.z;
    r.target = g.player; r.cooldown = 0; r.attackT = 0;
    const hp0 = g.player.hp;
    g.debugAdvance(0.45);
    return { hp0, hp: g.player.hp, mode: g.mode, target: r.target && r.target.role };
  });
  check('迅猛龙会攻击并造成伤害', bite.hp < bite.hp0 && bite.mode === 'playing' && bite.target === 'player',
    `hp ${bite.hp0} → ${bite.hp}`);

  // Pause freezes the clock
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const pausedA = await snapshot();
  await page.waitForTimeout(280);
  const pausedB = await snapshot();
  check('Esc 暂停且时间冻结', pausedA.mode === 'paused' && Math.abs(pausedB.elapsed - pausedA.elapsed) < 0.02
    && await page.locator('#pause').isVisible());
  await page.click('#pause-resume');
  await page.waitForTimeout(120);
  check('继续游戏', (await snapshot()).mode === 'playing');

  // Pause → menu
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  await page.click('#pause-menu');
  await page.waitForTimeout(200);
  check('暂停菜单返回主菜单', await page.evaluate(() => {
    const d = window.__dino;
    return d.game.mode === 'menu' && d.game.actors.length === 0
      && !document.getElementById('menu').classList.contains('hidden')
      && d.previews.trike.group.visible;
  }));

  // ——————————————————————————————————————————————————————————————
  //  T-Rex run: hunt, eat, win, restart, lose, persistence
  // ——————————————————————————————————————————————————————————————
  await page.click('.species-card[data-species=trex]');
  await page.click('#start-btn');
  await page.waitForFunction(() => window.__dino.game.mode === 'playing', null, { timeout: 15000 });
  await page.waitForTimeout(250);
  s = await snapshot();
  check('开始霸王龙生存', s.species === 'trex' && s.maxHp === 110 && s.juvenilesAlive === 2);

  const hunt = await page.evaluate(() => {
    const g = window.__dino.game;
    const a = g.actors.find((x) => x.role === 'prey' && x.alive);
    g.aimT = 0; g.player.yaw = 0; g.player.cooldown = 0; g.player.attackT = 0;
    a.x = g.player.x; a.z = g.player.z + 3.2; a.fleeT = 0; a.wanderT = 99;
    const hp0 = a.hp;
    g.playerAttack();
    const hp1 = a.hp;
    g.player.cooldown = 0; g.player.attackT = 0;
    a.x = g.player.x; a.z = g.player.z + 3.2;
    g.playerAttack();
    return { hp0, hp1, alive: a.alive, preyKills: g.stats.preyKills, carcasses: g.getSnapshot().carcasses };
  });
  check('霸王龙撕咬并击倒猎物', hunt.hp1 < hunt.hp0 && !hunt.alive && hunt.preyKills === 1 && hunt.carcasses === 1,
    `hp ${hunt.hp0} → ${hunt.hp1} → 0`);

  await page.evaluate(() => {
    const g = window.__dino.game;
    const c = g.actors.find((a) => a.role === 'prey' && !a.alive && a.bites > 0);
    g.debugTeleport(c.x + 2.1, c.z);
    g.hunger = 12; g.thirst = 80; g.interactCooldown = 0; g.aimT = 0;
  });
  await page.waitForTimeout(120);
  check('猎物尸体出现进食提示', (await page.locator('#prompt').isVisible())
    && (await page.locator('#prompt-label').textContent()) === '撕食猎物');
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(160);
  s = await snapshot();
  check('霸王龙进食恢复饱食', s.hunger > 38 && s.meals >= 1, `hunger ${s.hunger}, meals ${s.meals}`);

  // Win by running the last 0.25 s of the 3-day timer
  const won = await page.evaluate(() => {
    const d = window.__dino, g = d.game;
    g.player.hp = g.player.maxHp; g.hunger = 90; g.thirst = 90;
    g.elapsed = 110 * 3 - 0.25;
    g.debugAdvance(0.4);
    return { mode: g.mode, result: g.result, best: d.getBest() };
  });
  check('活过三天触发胜利结算', won.mode === 'ended' && won.result.outcome === 'won'
    && won.result.day === 3 && won.result.juvenilesAlive >= 1,
    `day ${won.result.day}, elapsed ${won.result.elapsed}`);
  check('胜利结算面板显示', await page.evaluate(() => {
    return !document.getElementById('result').classList.contains('hidden')
      && document.getElementById('result').dataset.outcome === 'won'
      && document.getElementById('result-title').textContent.includes('守住');
  }));
  check('最佳记录写入存储', !!won.best && won.best.seconds >= 330, JSON.stringify(won.best));

  await page.click('#result-again');
  await page.waitForFunction(() => window.__dino.game.mode === 'playing', null, { timeout: 15000 });
  await page.waitForTimeout(150);
  s = await snapshot();
  check('胜利后再来一局重置状态', s.elapsed < 2 && s.day === 1 && s.hp === s.maxHp
    && s.preyAlive === 10 && s.juvenilesAlive === 2 && s.mode === 'playing');

  // Lose
  const lost = await page.evaluate(() => {
    const g = window.__dino.game;
    const r = g.actors.find((a) => a.role === 'predator' && a.species === 'raptor' && a.alive);
    g.damageActor(g.player, 999, r);
    return { mode: g.mode, result: g.result };
  });
  check('生命归零触发失败结算', lost.mode === 'ended' && lost.result.outcome === 'lost'
    && lost.result.reasonText.includes('捕食者'), lost.result.reasonText);
  check('失败结算面板显示', await page.evaluate(() => {
    return !document.getElementById('result').classList.contains('hidden')
      && document.getElementById('result').dataset.outcome === 'lost'
      && document.getElementById('result-newbest').classList.contains('hidden');
  }));
  await page.click('#result-menu');
  await page.waitForTimeout(180);
  check('返回入口后最佳记录仍保留', await page.evaluate(() => {
    return window.__dino.game.mode === 'menu'
      && document.getElementById('best-run').textContent.includes('第 3 天')
      && window.__dino.getBest().seconds >= 330;
  }));

  await page.reload({ waitUntil: 'load' });
  await ready();
  check('刷新页面后最佳记录持久化', await page.evaluate(() => {
    return window.__dino.getBest() !== null && window.__dino.getBest().seconds >= 330
      && document.getElementById('best-run').textContent.includes('第 3 天');
  }));
  check('桌面端无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
  await context.close();

  // ——————————————————————————————————————————————————————————————
  //  Mobile / touch
  // ——————————————————————————————————————————————————————————————
  const mctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const mp = await mctx.newPage();
  const merrors = [];
  mp.on('console', (m) => { if (m.type() === 'error') merrors.push(m.text()); });
  mp.on('pageerror', (e) => merrors.push(e.message));
  await mp.goto(URL, { waitUntil: 'load', timeout: 120000 });
  await mp.waitForFunction(() => window.__dino && window.__dino.game, null, { timeout: 120000 });
  await mp.waitForFunction(() => {
    const l = document.getElementById('loading');
    return !l || l.classList.contains('is-hidden');
  }, null, { timeout: 30000 });
  check('手机端识别为触摸设备', await mp.evaluate(() => document.body.classList.contains('is-touch')));
  await mp.tap('#start-btn');
  await mp.waitForFunction(() => window.__dino.game.mode === 'playing', null, { timeout: 15000 });
  await mp.waitForTimeout(350);
  check('手机端 HUD 与触控按钮无重叠', await mp.evaluate(() => {
    const card = document.querySelector('.hud-card').getBoundingClientRect();
    const joy = document.getElementById('joystick').getBoundingClientRect();
    const attack = document.getElementById('btn-attack').getBoundingClientRect();
    return getComputedStyle(document.getElementById('touch')).display !== 'none'
      && card.bottom < joy.top + 1 && card.bottom < attack.top + 1
      && document.getElementById('btn-attack').getBoundingClientRect().right <= innerWidth + 1;
  }));
  check('手机端相机视野拉远', await mp.evaluate(() => window.__dino.camera.fov >= 58));

  const joyMove = await mp.evaluate(async () => {
    const g = window.__dino.game;
    const joy = document.getElementById('joystick');
    const r = joy.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    window.__joyTest = { x0: g.player.x, z0: g.player.z };
    joy.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 51, pointerType: 'touch', clientX: cx, clientY: cy, button: 0 }));
    joy.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 51, pointerType: 'touch', clientX: cx + 36, clientY: cy, button: 0 }));
    await new Promise((r) => setTimeout(r, 420));
    joy.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 51, pointerType: 'touch', clientX: cx + 36, clientY: cy, button: 0 }));
    return { x: g.player.x, z: g.player.z, x0: window.__joyTest.x0, z0: window.__joyTest.z0 };
  });
  check('虚拟摇杆能移动恐龙', joyMove.x > joyMove.x0 + 0.5, `x ${joyMove.x0} → ${joyMove.x}`);

  const touchAttack = await mp.evaluate(async () => {
    const g = window.__dino.game;
    const btn = document.getElementById('btn-attack');
    const n0 = g.stats.attacks;
    btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 52, pointerType: 'touch', button: 0 }));
    await new Promise((r) => setTimeout(r, 80));
    btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 52, pointerType: 'touch', button: 0 }));
    return { before: n0, after: g.stats.attacks };
  });
  check('触控攻击按钮生效', touchAttack.after > touchAttack.before, `${touchAttack.before} → ${touchAttack.after}`);
  check('手机端无控制台错误', merrors.length === 0, merrors.slice(0, 3).join(' | '));
  await mctx.close();
} catch (err) {
  console.error('VERIFY CRASH', err);
  failures++;
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
process.exitCode = failures ? 1 : 0;
