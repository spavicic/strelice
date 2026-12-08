// Application layer: screens, settings, progress, wiring engine <-> renderer.
import { MODES, TIERS, generateLevel, difficulty } from './core/generator.js';
import { Engine } from './core/engine.js';
import { Renderer2D } from './renderers/render2d.js';
import { Renderer3D } from './renderers/render3d.js';
import { RendererSphere } from './renderers/renderSphere.js';
import { sfx } from './audio.js';
import { motion, look, CUBE_STYLES } from './renderers/common.js';

const $ = (s) => document.querySelector(s);
const SAVE_KEY = 'strelice.save.v2';
const MAX_LEVEL = 200;

// ---------- settings & progress (auto-saved) ----------
const save = Object.assign(
  { unlocked: { flat: 1, diag: 1, cube: 1 }, current: {}, stars: {}, sound: true, vibrate: true, theme: 'auto', speed: 'vfast', cubeStyle: 'classic' },
  (() => { try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch { return {}; } })(),
);
save.unlocked = { flat: 1, diag: 1, cube: 1, sphere: 1, ...save.unlocked }; // modes added later
const persist = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));
// v2 levels (1.8.0): Easy/Medium were dropped, old level 31 is about the new level 1.
// Keep the player's place; old stars belong to boards that no longer exist.
if ((save.levels || 1) < 2) {
  for (const m of Object.keys(MODES)) {
    if (save.current[m]) save.current[m] = Math.max(1, save.current[m] - 30);
    save.unlocked[m] = Math.max(1, (save.unlocked[m] || 1) - 30);
  }
  save.stars = {};
  save.levels = 2;
  persist();
}
sfx.enabled = save.sound;

// arrow movement speed: duration multiplier
const SPEEDS = { slow: ['sporo', 1.7], normal: ['normalno', 1], fast: ['brzo', 0.6], vfast: ['vrlo brzo', 0.35] };
if (!save.speedChosen) save.speed = 'vfast';
const applySpeed = () => { motion.factor = (SPEEDS[save.speed] || SPEEDS.normal)[1]; };
applySpeed();
look.cube = CUBE_STYLES[save.cubeStyle] ? save.cubeStyle : 'classic';

let engine = null, view = null;
const cv = $('#cv');

// Screens: menu -> levels -> game. Each is a history entry, so the Android
// back gesture steps back one screen instead of closing the app.
const DEPTH = { menu: 0, levels: 1, game: 2 };
function show(id) {
  const cur = history.state?.s || 'menu';
  if (DEPTH[id] > DEPTH[cur]) history.pushState({ s: id }, '');
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
}

function startLevel(mode, level) {
  $('#oops').classList.remove('show');
  engine = new Engine(generateLevel(mode, level));
  save.current[mode] = level; persist();
  view?.destroy();
  show('game');
  $('#game').dataset.mode = mode;
  const View = { cube: Renderer3D, sphere: RendererSphere }[mode] || Renderer2D;
  view = new View(cv, engine, onTap);
  hideOverlay();
  updateHud();
}

function updateHud() {
  const max = engine.level.lives;
  $('#lvlLabel').textContent = `Razina ${engine.level.id}`;
  $('#tierLabel').textContent = `${MODES[engine.level.mode].name} · ${TIERS[engine.level.difficulty]}`;
  $('#hearts').innerHTML = Array.from({ length: max }, (_, i) => `<span class="heart ${i < engine.lives ? '' : 'lost'}">♥</span>`).join('');
  $('#hintCount').textContent = engine.hints;
  $('#hintBtn').disabled = engine.hints <= 0 || !!engine.over;
  $('#prevLvl').disabled = engine.level.id <= 1;
  $('#nextLvl').disabled = engine.level.id >= MAX_LEVEL;
  $('#left').textContent = engine.remaining();
}

// a random curse pops up (and is spoken) on every collision
const CURSES = ['Fuck', 'Shit', 'Dammit'];
function oops() {
  if (save.curses === false) return;
  const w = CURSES[Math.floor(Math.random() * CURSES.length)];
  sfx.say(w);
  const el = $('#oops');
  el.textContent = w + '!';
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
// drop the class when done, or the animation replays whenever the game screen is shown again
$('#oops').addEventListener('animationend', (e) => e.target.classList.remove('show'));

function onTap(a) {
  if (a.busy) return;
  const r = engine.tap(a);
  if (!r) return;
  view.setHint(null);
  if (r.ok) {
    view.animateExit(a, r.steps);
    sfx.whoosh();
    if (engine.over === 'won') win();
  } else {
    a.busy = true; setTimeout(() => { a.busy = false; }, 450 * motion.factor);
    view.animateBump(a, r.blocker, r.steps);
    sfx.bump();
    oops();
    if (save.vibrate) navigator.vibrate?.(70);
    if (engine.over === 'lost') {
      const lv = engine.level;
      setTimeout(() => { sfx.lose(); overlay('Ups!', 'Nestalo ti je života.', 'Pokušaj ponovo', () => startLevel(lv.mode, lv.id)); }, 700);
    }
  }
  updateHud();
}

function win() {
  const lv = engine.level, lost = lv.lives - engine.lives;
  const stars = lost === 0 ? 3 : lost === 1 ? 2 : 1;
  const k = `${lv.mode}-${lv.id}`;
  save.stars[k] = Math.max(save.stars[k] || 0, stars);
  save.unlocked[lv.mode] = Math.max(save.unlocked[lv.mode], lv.id + 1);
  save.current[lv.mode] = lv.id + 1;
  persist();
  setTimeout(() => {
    sfx.win();
    overlay('Bravo!', `Razina ${lv.id} riješena`, 'Sljedeća razina', () => startLevel(lv.mode, lv.id + 1), stars);
  }, 650);
}

function overlay(title, text, btn, action, stars = null) {
  $('#ovTitle').textContent = title;
  $('#ovText').textContent = text;
  $('#ovStars').innerHTML = stars === null ? '' : [1, 2, 3].map((i) => `<span class="star ${i <= stars ? 'on' : ''}">★</span>`).join('');
  $('#ovBtn').textContent = btn;
  $('#ovBtn').onclick = action;
  $('#overlay').classList.remove('hidden');
}
function hideOverlay() { $('#overlay').classList.add('hidden'); }

// ---------- menu ----------
const THEMES = { auto: 'Tema: auto', dark: 'Tema: tamna', light: 'Tema: svijetla' };

function applyTheme() {
  if (save.theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = save.theme;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]').content = bg;
  view?.themeChanged();
}

function renderMenu() {
  for (const card of document.querySelectorAll('.mode-card')) {
    const m = card.dataset.mode;
    const done = solved(m);
    const stars = Object.entries(save.stars).filter(([k]) => k.startsWith(m + '-')).reduce((a, [, v]) => a + v, 0);
    card.querySelector('.progress').textContent = done ? `Riješeno ${done} · ★ ${stars}` : 'Novo';
  }
  $('#themeBtn').textContent = THEMES[save.theme];
  $('#soundBtn').textContent = save.sound ? 'Zvuk: uklj.' : 'Zvuk: isklj.';
  $('#cubeStyleBtn').textContent = 'Stil: ' + CUBE_STYLES[look.cube].name;
  $('#speedBtn').textContent = 'Brzina: ' + (SPEEDS[save.speed] || SPEEDS.normal)[0];
  $('#vibBtn').textContent = save.vibrate ? 'Vibracija: uklj.' : 'Vibracija: isklj.';
  $('#curseBtn').textContent = save.curses === false ? 'Psovke: isklj.' : 'Psovke: uklj.';
  $('#ver').textContent = 'v' + (window.APP_VERSION || '?');
  show('menu');
}

const solved = (m) => Object.keys(save.stars).filter((k) => k.startsWith(m + '-')).length;

// ---------- level select ----------
let levelsMode = 'flat';
function renderLevels(mode) {
  levelsMode = mode;
  const cur = Math.min(save.current[mode] || 1, MAX_LEVEL);
  $('#lvTitle').textContent = MODES[mode].name;
  $('#lvSub').textContent = `Riješeno ${solved(mode)} od ${MAX_LEVEL}`;
  $('#continueBtn').textContent = save.current[mode] ? `Nastavi · Razina ${cur}` : 'Započni · Razina 1';
  let html = '', tier = -1;
  for (let l = 1; l <= MAX_LEVEL; l++) {
    const t = difficulty(mode, l).tier;
    if (t !== tier) {
      if (tier >= 0) html += '</div>';
      html += `<h3 class="tier-h">${TIERS[t]}</h3><div class="lv-grid">`;
      tier = t;
    }
    const st = save.stars[`${mode}-${l}`] || 0;
    html += `<button class="lv-btn${st ? ' done' : ''}${l === cur ? ' current' : ''}" data-l="${l}"><b>${l}</b><small>${st ? '★'.repeat(st) + '☆'.repeat(3 - st) : ''}</small></button>`;
  }
  $('#levelGrid').innerHTML = html + '</div>';
  show('levels');
  $('#levelGrid .current')?.scrollIntoView({ block: 'center' });
}

function toMenu() { hideOverlay(); view?.destroy(); view = null; renderMenu(); }
function toLevels() { hideOverlay(); view?.destroy(); view = null; renderLevels(levelsMode); }
const goBack = () => history.back();

document.querySelectorAll('.mode-card').forEach((card) => card.addEventListener('click', () => {
  sfx.ac();
  renderLevels(card.dataset.mode);
}));
$('#continueBtn').onclick = () => startLevel(levelsMode, Math.min(save.current[levelsMode] || 1, MAX_LEVEL));
$('#levelGrid').addEventListener('click', (e) => {
  const b = e.target.closest('.lv-btn');
  if (b) startLevel(levelsMode, Number(b.dataset.l));
});
$('#lvBack').onclick = goBack;
$('#themeBtn').onclick = () => { const k = Object.keys(THEMES); save.theme = k[(k.indexOf(save.theme) + 1) % k.length]; persist(); applyTheme(); renderMenu(); };
$('#soundBtn').onclick = () => { save.sound = sfx.enabled = !save.sound; persist(); renderMenu(); };
$('#cubeStyleBtn').onclick = () => {
  const k = Object.keys(CUBE_STYLES);
  look.cube = save.cubeStyle = k[(k.indexOf(look.cube) + 1) % k.length];
  persist(); renderMenu();
};
$('#speedBtn').onclick = () => { const k = Object.keys(SPEEDS); save.speed = k[(k.indexOf(save.speed) + 1) % k.length]; save.speedChosen = true; persist(); applySpeed(); renderMenu(); };
$('#curseBtn').onclick = () => { save.curses = save.curses === false; persist(); renderMenu(); };
$('#vibBtn').onclick = () => { save.vibrate = !save.vibrate; persist(); if (save.vibrate) navigator.vibrate?.(40); renderMenu(); };
$('#backBtn').onclick = goBack;
$('#ovMenu').onclick = goBack;
$('#restartBtn').onclick = () => startLevel(engine.level.mode, engine.level.id);
$('#prevLvl').onclick = () => startLevel(engine.level.mode, engine.level.id - 1);
$('#nextLvl').onclick = () => startLevel(engine.level.mode, engine.level.id + 1);
$('#fitBtn').onclick = () => view?.fit();
$('#hintBtn').onclick = () => { const a = engine.hint(); if (a) { view.setHint(a); updateHud(); } };

matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
new ResizeObserver(() => view?.resize()).observe($('.stage'));
(function loop(now) { view?.render(now); requestAnimationFrame(loop); })(performance.now());

history.replaceState({ s: 'menu' }, '');
window.addEventListener('popstate', () => {
  const s = history.state?.s || 'menu';
  if (s === 'menu') toMenu();
  else if (s === 'levels') toLevels();
});

applyTheme();
renderMenu();

// ---------- "Install game" button ----------
// Chrome on Android fires beforeinstallprompt when the game can be installed;
// the button then opens the system install dialog. Other browsers get
// short instructions instead. Hidden when already running as an installed app.
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function updateInstall() {
  $('#installBox').classList.toggle('hidden', standalone() || !!save.installed);
}
$('#installBtn').onclick = async () => {
  const p = window.__installPrompt;
  if (p) {
    p.prompt();
    const { outcome } = await p.userChoice;
    window.__installPrompt = null;
    if (outcome === 'accepted') { save.installed = true; persist(); updateInstall(); }
    return;
  }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $('#installHelp').textContent = ios
    ? 'U Safariju dodirni Dijeli (□↑) pa „Dodaj na početni zaslon”.'
    : 'U izborniku preglednika (⋮ gore desno) odaberi „Instaliraj aplikaciju” ili „Dodaj na početni zaslon”.';
  $('#installHelp').classList.remove('hidden');
};
addEventListener('installable', () => { save.installed = false; persist(); updateInstall(); });
addEventListener('appinstalled', () => { save.installed = true; persist(); updateInstall(); });
updateInstall();

// ---------- service worker: offline play + one-tap updates ----------
// Skipped on localhost during development (add ?sw=1 to test it locally).
const devHost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !location.search.includes('sw=1');
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !devHost) {
  let updating = false; // set when the user taps "Osvježi"
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    const ask = (w) => {
      $('#toast').classList.remove('hidden');
      $('#toastBtn').onclick = () => { updating = true; w.postMessage('SKIP_WAITING'); };
    };
    if (reg.waiting) ask(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ask(w); });
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating) { updating = false; location.reload(); }
  });
}
