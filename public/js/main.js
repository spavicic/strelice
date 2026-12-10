// Application layer: screens, settings, progress, wiring engine <-> renderer.
import { MODES, TIERS, generateLevel, difficulty } from './core/generator.js';
import { Engine } from './core/engine.js';
import { Renderer2D } from './renderers/render2d.js';
import { Renderer3D } from './renderers/render3d.js';
import { RendererSphere } from './renderers/renderSphere.js';
import { RendererTwin } from './renderers/renderTwin.js';
import { sfx } from './audio.js';
import { motion, look, CUBE_STYLES } from './renderers/common.js';

const $ = (s) => document.querySelector(s);
const OLD_SAVE_KEY = 'strelice.save.v2';      // before players (single save)
const STORE_KEY = 'strelice.players.v1';
const MAX_LEVEL = 200;
const HISTORY_MAX = 300;

// ---------- players: each has own progress, settings and history (auto-saved) ----------
const AVATARS = ['🦊', '🦄', '🐼', '🐸', '🐯', '🐙', '🐧', '🦁', '🐨', '🐰', '🐻', '🐵', '🐢', '🦉', '🐳', '🐝'];
const COLORS = ['#e8590c', '#d6336c', '#1c7ed6', '#2f9e44', '#ae3ec9', '#f08c00', '#0c8599', '#5c7cfa'];

const freshData = () => ({ levels: 2, history: [] });
// defaults + migrations for one player's data
function normalize(d) {
  d = Object.assign({ current: {}, stars: {}, sound: true, vibrate: true, theme: 'auto', speed: 'vfast', cubeStyle: 'classic', lives: 3, specials: true, yellow: true, history: [] }, d);
  d.unlocked = { flat: 1, diag: 1, cube: 1, sphere: 1, twin: 1, ...d.unlocked }; // modes added later
  // v2 levels (1.8.0): Easy/Medium were dropped, old level 31 is about the new level 1.
  // Keep the player's place; old stars belong to boards that no longer exist.
  if ((d.levels || 1) < 2) {
    for (const m of Object.keys(MODES)) {
      if (d.current[m]) d.current[m] = Math.max(1, d.current[m] - 30);
      d.unlocked[m] = Math.max(1, (d.unlocked[m] || 1) - 30);
    }
    d.stars = {};
    d.levels = 2;
  }
  if (!d.speedChosen) d.speed = 'vfast';
  // 1.16.0: special arrows are on by default (also for players made before)
  if (!d.specialsOn) { d.specials = true; d.specialsOn = true; }
  return d;
}

const store = (() => {
  try { const s = JSON.parse(localStorage.getItem(STORE_KEY)); if (s?.users?.length) return s; } catch { /* new */ }
  // first start: Ida and Stipica; an existing single save becomes Stipica's
  let old = null;
  try { old = JSON.parse(localStorage.getItem(OLD_SAVE_KEY)); } catch { /* none */ }
  return {
    active: null, installed: !!old?.installed,
    users: [
      { id: 'ida', name: 'Ida', avatar: '🦄', color: '#d6336c', data: freshData() },
      { id: 'stipica', name: 'Stipica', avatar: '🦊', color: '#e8590c', data: old || freshData() },
    ],
  };
})();
for (const u of store.users) u.data = normalize(u.data);
const user = () => store.users.find((u) => u.id === store.active);
let save = (user() || store.users[0]).data; // the active player's data
const persist = () => localStorage.setItem(STORE_KEY, JSON.stringify(store));
persist();

// arrow movement speed: duration multiplier
const SPEEDS = { slow: ['sporo', 1.7], normal: ['normalno', 1], fast: ['brzo', 0.6], vfast: ['vrlo brzo', 0.35] };
const applySpeed = () => { motion.factor = (SPEEDS[save.speed] || SPEEDS.normal)[1]; };
// apply the active player's settings
function applySettings() {
  sfx.enabled = save.sound;
  applySpeed();
  look.cube = CUBE_STYLES[save.cubeStyle] ? save.cubeStyle : 'classic';
  applyTheme();
  if (view) view.dirty = true;
}
function switchUser(id) {
  store.active = id;
  save = user().data;
  persist();
  applySettings();
}

let engine = null, view = null;
const cv = $('#cv');

// Screens: menu -> levels -> game. Each is a history entry, so the Android
// back gesture steps back one screen instead of closing the app.
const DEPTH = { menu: 0, players: 1, history: 1, levels: 1, game: 2 };
function show(id) {
  const cur = history.state?.s || 'menu';
  if (DEPTH[id] > DEPTH[cur]) history.pushState({ s: id }, '');
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
}

function startLevel(mode, level) {
  $('#oops').classList.remove('show');
  const lv = generateLevel(mode, level, { specials: !!save.specials, yellow: !!save.yellow });
  lv.lives = save.lives; // chosen in the settings
  engine = new Engine(lv);
  engine.t0 = Date.now(); engine.logged = false;
  save.current[mode] = level; persist();
  view?.destroy();
  show('game');
  $('#game').dataset.mode = mode;
  $('#yellowTip').classList.toggle('hidden', !engine.topo.yellow?.length);
  const View = { cube: Renderer3D, sphere: RendererSphere, twin: RendererTwin }[mode] || Renderer2D;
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
  if (r.ice) { sfx.crack(); if (save.vibrate) navigator.vibrate?.(20); view.dirty = true; return; } // ice broken, next tap moves it
  if (r.locked) { // shows which key arrow it waits for; no life lost
    a.busy = true; setTimeout(() => { a.busy = false; }, 450 * motion.factor);
    view.animateBump(a, r.key, 0.9);
    sfx.locked();
    return;
  }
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
      logGame('l');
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
  logGame('w', stars);
  persist();
  setTimeout(() => {
    sfx.win();
    overlay('Bravo!', `Razina ${lv.id} riješena`, 'Sljedeća razina', () => startLevel(lv.mode, lv.id + 1), stars);
  }, 650);
}

// one line in the player's history per finished level
function logGame(result, stars = 0) {
  if (engine.logged) return;
  engine.logged = true;
  const lv = engine.level;
  save.history.unshift({ t: Date.now(), m: lv.mode, l: lv.id, r: result, s: stars, d: Math.round((Date.now() - engine.t0) / 1000), x: lv.lives - engine.lives, ...(engine.topo.yellow?.length ? { y: engine.topo.yellow.length } : {}) });
  save.history.length = Math.min(save.history.length, HISTORY_MAX);
  persist();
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
  const u = user();
  $('#who').innerHTML = u ? `${avatar(u)}<span><b>${esc(u.name)}</b><small>promijeni igrača</small></span>` : '';
  renderSettings();
  $('#ver').textContent = 'v' + (window.APP_VERSION || '?');
  show('menu');
}

function renderSettings() {
  $('#themeBtn').textContent = THEMES[save.theme];
  $('#soundBtn').textContent = save.sound ? 'Zvuk: uklj.' : 'Zvuk: isklj.';
  $('#cubeStyleBtn').textContent = 'Stil: ' + CUBE_STYLES[look.cube].name;
  $('#speedBtn').textContent = 'Brzina: ' + (SPEEDS[save.speed] || SPEEDS.normal)[0];
  $('#vibBtn').textContent = save.vibrate ? 'Vibracija: uklj.' : 'Vibracija: isklj.';
  $('#curseBtn').textContent = save.curses === false ? 'Psovke: isklj.' : 'Psovke: uklj.';
  $('#livesBtn').textContent = 'Životi: ' + save.lives;
  $('#specialBtn').textContent = save.specials ? 'Posebne strelice: uklj.' : 'Posebne strelice: isklj.';
  $('#yellowBtn').textContent = save.yellow ? 'Žuti bridovi: uklj.' : 'Žuti bridovi: isklj.';
}
// a setting changed: save, relabel, redraw the board if a game is open
function changed() { persist(); renderSettings(); if (view) view.dirty = true; }

// ---------- settings during a game: the same chips in a bottom sheet ----------
function openSheet() {
  $('#sheetBody').appendChild($('#settings'));
  $('#sheet').classList.remove('hidden');
}
function closeSheet() {
  if ($('#sheet').classList.contains('hidden')) return;
  $('#sheet').classList.add('hidden');
  $('#settingsHome').appendChild($('#settings'));
}
$('#gearBtn').onclick = openSheet;
$('#sheetClose').onclick = closeSheet;
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });

// ---------- players ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const avatar = (u, big = false) => `<span class="avatar${big ? ' big' : ''}" style="--c:${u.color}">${u.avatar}</span>`;
const totalStars = (d) => Object.values(d.stars).reduce((a, v) => a + v, 0);

function renderPlayers() {
  $('#plTitle').textContent = store.active ? 'Igrači' : 'Tko igra?';
  $('#plBack').classList.toggle('invisible', !store.active);
  $('#playerList').innerHTML = store.users.map((u) => `
    <div class="player${u.id === store.active ? ' on' : ''}" data-id="${u.id}">
      ${avatar(u, true)}
      <b>${esc(u.name)}</b>
      <small>★ ${totalStars(u.data)} · ${u.data.history.length} igara</small>
      ${store.users.length > 1 ? `<button class="del" data-del="${u.id}" aria-label="Obriši">×</button>` : ''}
    </div>`).join('') + '<button class="player add" id="addPlayer"><span class="avatar big plus">+</span><b>Dodaj igrača</b></button>';
  $('#newPlayer').classList.add('hidden');
  show('players');
}

let newAvatar = AVATARS[0];
function openNewPlayer() {
  const used = new Set(store.users.map((u) => u.avatar));
  newAvatar = AVATARS.find((a) => !used.has(a)) || AVATARS[0];
  $('#npName').value = '';
  $('#npAvatars').innerHTML = AVATARS.map((a) => `<button class="pick${a === newAvatar ? ' on' : ''}" data-a="${a}">${a}</button>`).join('');
  $('#newPlayer').classList.remove('hidden');
  $('#npName').focus();
}
$('#npAvatars').addEventListener('click', (e) => {
  const b = e.target.closest('.pick');
  if (!b) return;
  newAvatar = b.dataset.a;
  for (const x of $('#npAvatars').children) x.classList.toggle('on', x === b);
});
$('#npSave').onclick = () => {
  const name = $('#npName').value.trim().slice(0, 20);
  if (!name) { $('#npName').focus(); return; }
  const id = 'u' + Date.now().toString(36);
  store.users.push({ id, name, avatar: newAvatar, color: COLORS[store.users.length % COLORS.length], data: normalize(freshData()) });
  persist();
  renderPlayers();
};
$('#npCancel').onclick = () => $('#newPlayer').classList.add('hidden');
$('#playerList').addEventListener('click', (e) => {
  if (e.target.closest('#addPlayer')) { openNewPlayer(); return; }
  const del = e.target.closest('[data-del]');
  if (del) {
    const u = store.users.find((x) => x.id === del.dataset.del);
    if (!confirm(`Obrisati igrača ${u.name}? Njegov napredak i povijest bit će izgubljeni.`)) return;
    store.users = store.users.filter((x) => x !== u);
    if (store.active === u.id) { store.active = null; save = store.users[0].data; }
    persist();
    renderPlayers();
    return;
  }
  const p = e.target.closest('.player[data-id]');
  if (p) { switchUser(p.dataset.id); goBack(); }
});
$('#who').onclick = renderPlayers;
$('#plBack').onclick = () => goBack();

// ---------- history ----------
function fmtTime(s) { return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function fmtDate(t) {
  const d = new Date(t), today = new Date();
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === today.toDateString() ? `danas ${hm}` : `${d.getDate()}.${d.getMonth() + 1}. ${hm}`;
}
function renderHistory() {
  const u = user(), h = save.history;
  $('#hiWho').innerHTML = `${avatar(u)}<b>${esc(u.name)}</b>`;
  const wins = h.filter((e) => e.r === 'w').length;
  const time = h.reduce((a, e) => a + e.d, 0);
  $('#hiStats').innerHTML = `
    <div><b>${h.length}</b><small>odigrano</small></div>
    <div><b>${wins}</b><small>riješeno</small></div>
    <div><b>${h.length ? Math.round((100 * wins) / h.length) : 0} %</b><small>uspjeh</small></div>
    <div><b>${fmtTime(time)}</b><small>vrijeme</small></div>` +
    Object.keys(MODES).map((m) => `<div class="mode-stat"><b>${MODES[m].name}</b><small>riješeno ${solved(m)} · ★ ${Object.entries(save.stars).filter(([k]) => k.startsWith(m + '-')).reduce((a, [, v]) => a + v, 0)} · sada razina ${save.current[m] || 1}</small></div>`).join('');
  $('#hiList').innerHTML = h.length ? h.map((e) => `
    <li class="${e.r === 'w' ? 'won' : 'lost'}">
      <span class="res">${e.r === 'w' ? '★'.repeat(e.s) + '☆'.repeat(3 - e.s) : '✗'}</span>
      <span class="what"><b>${MODES[e.m].name} · Razina ${e.l}</b><small>${fmtDate(e.t)} · ${fmtTime(e.d)}${e.x ? ` · −${e.x} ♥` : ''}${e.y ? ' · žuti bridovi' : ''}</small></span>
    </li>`).join('') : '<li class="empty">Još nema odigranih razina.</li>';
  show('history');
}
$('#historyBtn').onclick = renderHistory;
$('#hiBack').onclick = () => goBack();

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

function leaveGame() { closeSheet(); hideOverlay(); view?.destroy(); view = null; }
function toMenu() {
  leaveGame();
  if (!user()) switchUser(store.users[0].id); // backed out of "Tko igra?"
  renderMenu();
}
function toLevels() { leaveGame(); renderLevels(levelsMode); }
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
$('#themeBtn').onclick = () => { const k = Object.keys(THEMES); save.theme = k[(k.indexOf(save.theme) + 1) % k.length]; applyTheme(); changed(); };
$('#soundBtn').onclick = () => { save.sound = sfx.enabled = !save.sound; changed(); };
$('#cubeStyleBtn').onclick = () => {
  const k = Object.keys(CUBE_STYLES);
  look.cube = save.cubeStyle = k[(k.indexOf(look.cube) + 1) % k.length];
  changed();
};
$('#speedBtn').onclick = () => { const k = Object.keys(SPEEDS); save.speed = k[(k.indexOf(save.speed) + 1) % k.length]; save.speedChosen = true; applySpeed(); changed(); };
$('#curseBtn').onclick = () => { save.curses = save.curses === false; changed(); };
// rocks, ice and key/lock arrows; takes effect from the next level started
// two cubes: edges that are no way out; from the next level started
$('#yellowBtn').onclick = () => { save.yellow = !save.yellow; changed(); };
$('#specialBtn').onclick = () => { save.specials = !save.specials; changed(); };
const LIVES = [3, 5, 7, 10];
$('#livesBtn').onclick = () => {
  const old = save.lives;
  save.lives = LIVES[(LIVES.indexOf(old) + 1) % LIVES.length];
  // a running game gets the difference right away
  if (engine && !engine.over && view) {
    engine.level.lives = save.lives;
    engine.lives = Math.max(1, engine.lives + save.lives - old);
    updateHud();
  }
  changed();
};
$('#vibBtn').onclick = () => { save.vibrate = !save.vibrate; if (save.vibrate) navigator.vibrate?.(40); changed(); };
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

applySettings();
renderMenu();
if (!user()) renderPlayers(); // first start: who is playing?

// ---------- "Install game" button ----------
// Chrome on Android fires beforeinstallprompt when the game can be installed;
// the button then opens the system install dialog. Other browsers get
// short instructions instead. Hidden when already running as an installed app.
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function updateInstall() {
  $('#installBox').classList.toggle('hidden', standalone() || !!store.installed);
}
$('#installBtn').onclick = async () => {
  const p = window.__installPrompt;
  if (p) {
    p.prompt();
    const { outcome } = await p.userChoice;
    window.__installPrompt = null;
    if (outcome === 'accepted') { store.installed = true; persist(); updateInstall(); }
    return;
  }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $('#installHelp').textContent = ios
    ? 'U Safariju dodirni Dijeli (□↑) pa „Dodaj na početni zaslon”.'
    : 'U izborniku preglednika (⋮ gore desno) odaberi „Instaliraj aplikaciju” ili „Dodaj na početni zaslon”.';
  $('#installHelp').classList.remove('hidden');
};
addEventListener('installable', () => { store.installed = false; persist(); updateInstall(); });
addEventListener('appinstalled', () => { store.installed = true; persist(); updateInstall(); });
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
