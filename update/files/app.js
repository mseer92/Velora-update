'use strict';

/* Список источников SOURCES лежит в sources.js, живые обои WP — в wallpapers.js */

const CATS = ['Все', 'Веб', 'Знания', 'Видео', 'Картинки', 'Новости', 'Соцсети', 'Код', 'Покупки', 'Карты'];
const DEFAULT_SELECTED = ['google', 'yandex', 'wiki_ru', 'youtube', 'reddit'];
const MAX_MULTI = 15;
// Сетевые ошибки Chromium: обрыв, таймаут, нет DNS/интернета, смена сети и т.п.
const NET_ERRORS = new Set([-7, -21, -100, -101, -102, -105, -106, -109, -118, -130, -324]);
const RETRY_DELAYS = [2, 4, 8, 15, 30]; // секунды между автоповторами
const DEFAULT_TILES = [
  { name: 'YouTube', url: 'https://www.youtube.com' },
  { name: 'Яндекс', url: 'https://yandex.ru' },
  { name: 'Википедия', url: 'https://ru.wikipedia.org' },
  { name: 'GitHub', url: 'https://github.com' },
  { name: 'VK', url: 'https://vk.com' },
  { name: 'Ozon', url: 'https://www.ozon.ru' },
  { name: 'Авито', url: 'https://www.avito.ru' },
  { name: 'Карты', url: 'https://yandex.ru/maps' }
];
const MAX_TILES = 10;

/* ---------- Состояние ---------- */
const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }
};

let selected = new Set(store.get('selected', DEFAULT_SELECTED).filter((id) => SOURCES.some((s) => s.id === id)));
let netMode = store.get('netMode', 'direct');
if (netMode !== 'direct' && netMode !== 'system') netMode = 'direct';
let mode = store.get('mode', 'multi');
if (mode !== 'multi' && !SOURCES.some((s) => s.id === mode)) mode = 'multi';
let tiles = store.get('tiles', DEFAULT_TILES);
if (!Array.isArray(tiles) || tiles.some((x) => !x || typeof x.url !== 'string')) tiles = DEFAULT_TILES.slice();
if (store.get('ui', 0) < 2) { // первый запуск: обои и затемнение по умолчанию
  store.set('wp', 'papercut');
  store.set('wpDim', 15);
  store.set('ui', 2);
}
let glassBlur = store.get('glassBlur', false) === true;
let wpId = store.get('wp', 'papercut');
let wpDim = store.get('wpDim', 15);
let musicOn = store.get('musicOn', true);
let musicVol = store.get('musicVol', 35);
let musicMode = store.get('musicMode', 'ambient');
if (musicMode !== 'file') musicMode = 'ambient';
let wpFps = Number(store.get('wpFps', 30));
if (![15, 30, 60].includes(wpFps)) wpFps = 30;
let currentCat = 'Все';
let tabs = [];
let activeId = null;
let nextId = 1;

const UA = navigator.userAgent.replace(/\s?Electron\/\S+/i, '').replace(/\s?omnisearch\/\S+/i, '');

/* ---------- Утилиты ---------- */
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2800);
}

function looksLikeUrl(s) {
  s = s.trim();
  if (/\s/.test(s)) return false;
  if (/^(https?:\/\/|file:\/\/|about:)/i.test(s)) return true;
  return /^(localhost|(\d{1,3}\.){3}\d{1,3}|([a-z0-9-]+\.)+[a-z]{2,})(:\d+)?([\/?#]\S*)?$/i.test(s);
}

function normalizeUrl(s) {
  s = s.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^about:/i.test(s) ? s : 'https://' + s;
}

function buildUrl(source, query) {
  return source.url.replace('%s', encodeURIComponent(query));
}

function hostOf(url) {
  try { return new URL(normalizeUrl(url)).hostname.replace(/^www\./, ''); } catch { return url; }
}

// Адрес для показа в строке: кириллица и пробелы читаемо, как в Chrome
function pretty(u) {
  try { const d = decodeURI(u); return /\s/.test(d) ? u : d; } catch { return u; }
}

function updateDuck() { Music.setDuck(tabs.some((t) => t.playing)); }

function getTab(id) { return tabs.find((t) => t.id === id); }
function activeTab() { return getTab(activeId); }

/* ---------- Вкладки ---------- */
function createTab(url, activate = true, lazy = false) {
  const tab = { id: nextId++, home: !url, wv: null, title: '', url: '', icon: '', loading: false, el: null, failed: null, err: null, retryTimer: null, playing: false, pending: null, kicked: false };

  const el = document.createElement('div');
  el.className = 'tab';
  el.innerHTML = '<img alt="" hidden><span class="title"></span><button class="x" title="Закрыть (Ctrl+W)">\u00d7</button>';
  el.addEventListener('click', () => switchTab(tab.id));
  el.addEventListener('auxclick', (e) => { if (e.button === 1) closeTab(tab.id); });
  el.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); closeTab(tab.id); });
  tab.el = el;
  $('tabs').appendChild(el);
  tabs.push(tab);

  if (url && lazy && !activate) { tab.pending = url; tab.url = url; tab.home = false; } // загрузится позже, по очереди или при открытии
  else if (url) attachWebview(tab, url);
  renderTab(tab);
  if (activate) switchTab(tab.id);
  return tab;
}

// Фоновые вкладки грузим по одной: пока открывается нужная, остальные не отнимают у неё сеть и процессор
function prefetchNext() {
  const t = tabs.find((x) => x.pending);
  if (!t) return;
  const u = t.pending;
  t.pending = null;
  attachWebview(t, u);
}
function kickPrefetch(tab) {
  if (tab.kicked) return;
  tab.kicked = true;
  setTimeout(prefetchNext, 120);
}

// Прогрев соединения: DNS, TCP и TLS открываются заранее
const warmed = new Map();
function warm(urls) {
  const now = Date.now();
  const fresh = urls.filter((u) => { const k = hostOf(u); if (now - (warmed.get(k) || 0) < 60000) return false; warmed.set(k, now); return true; });
  if (fresh.length && window.api && window.api.preconnect) window.api.preconnect(fresh.map(normalizeUrl));
}

function attachWebview(tab, url) {
  const wv = document.createElement('webview');
  wv.setAttribute('partition', 'persist:omnisearch');
  wv.setAttribute('allowpopups', '');
  wv.setAttribute('useragent', UA);
  wv.setAttribute('src', url);
  tab.wv = wv;
  tab.home = false;
  tab.url = url;
  $('content').appendChild(wv);

  wv.addEventListener('page-title-updated', (e) => { tab.title = e.title; renderTab(tab); });
  wv.addEventListener('page-favicon-updated', (e) => { tab.icon = (e.favicons && e.favicons[0]) || ''; renderTab(tab); });
  wv.addEventListener('media-started-playing', () => { tab.playing = true; updateDuck(); });
  wv.addEventListener('media-paused', () => { tab.playing = false; updateDuck(); });
  wv.addEventListener('did-start-loading', () => { tab.loading = true; refreshToolbar(); });
  wv.addEventListener('did-stop-loading', () => { tab.loading = false; refreshToolbar(); kickPrefetch(tab); });
  const onNav = (e) => {
    if (e.isMainFrame === false) return;
    if (/^chrome-error:/i.test(e.url)) return; // служебная страница ошибки
    tab.url = e.url;
    tab.failed = null; // успешно перешли — повторы не нужны
    tab.err = null;
    clearTimeout(tab.retryTimer);
    if (tab.id === activeId) { $('omnibox').value = pretty(tab.url); refreshToolbar(); }
  };
  wv.addEventListener('did-navigate', onNav);
  wv.addEventListener('did-navigate-in-page', onNav);
  wv.addEventListener('did-fail-load', (e) => {
    if (!e.isMainFrame || e.errorCode === -3) return; // -3: загрузку отменили сами
    kickPrefetch(tab);
    if (NET_ERRORS.has(e.errorCode)) {
      const same = tab.failed && tab.failed.url === e.validatedURL;
      tab.failed = { url: e.validatedURL, tries: same ? tab.failed.tries : 0 };
      tab.err = { url: e.validatedURL, desc: e.errorDescription, net: true };
      scheduleRetry(tab);
    } else {
      tab.err = { url: e.validatedURL, desc: e.errorDescription || String(e.errorCode), net: false };
    }
    refreshToolbar();
  });
}

function navigateTab(tab, url) {
  if (tab.home || !tab.wv) {
    attachWebview(tab, url);
    renderTab(tab);
    switchTab(tab.id);
  } else {
    clearTimeout(tab.retryTimer);
    tab.failed = null;
    tab.err = null;
    refreshToolbar();
    tab.wv.loadURL(url).catch(() => { /* ошибки покажет did-fail-load */ });
  }
}

function renderTab(tab) {
  const title = tab.home ? 'Новая вкладка' : (tab.title || (tab.url ? hostOf(tab.url) : 'Загрузка…'));
  tab.el.querySelector('.title').textContent = title;
  tab.el.title = title;
  const img = tab.el.querySelector('img');
  if (tab.icon && !tab.home) { img.src = tab.icon; img.hidden = false; } else { img.hidden = true; }
}

function switchTab(id) {
  activeId = id;
  const target = getTab(id);
  if (target && target.pending) { const u = target.pending; target.pending = null; attachWebview(target, u); }
  for (const t of tabs) {
    t.el.classList.toggle('active', t.id === id);
    if (t.wv) t.wv.classList.toggle('active', t.id === id);
  }
  const tab = activeTab();
  const isHome = !!(tab && tab.home);
  $('homepage').classList.toggle('active', isHome);
  WP.setVisible(isHome); // обои крутятся только на видимой стартовой странице
  $('omnibox').value = tab && !isHome ? pretty(tab.url) : '';
  refreshToolbar();
  if (isHome) $('homeinput').focus();
}

function closeTab(id) {
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const tab = tabs[i];
  clearTimeout(tab.retryTimer);
  tab.el.remove();
  if (tab.wv) tab.wv.remove();
  tabs.splice(i, 1);
  updateDuck();
  if (!tabs.length) { createTab(); return; }
  if (activeId === id) switchTab(tabs[Math.min(i, tabs.length - 1)].id);
}

function refreshToolbar() {
  const tab = activeTab();
  let canBack = false, canFwd = false;
  if (tab && tab.wv) {
    try { canBack = tab.wv.canGoBack(); canFwd = tab.wv.canGoForward(); } catch { /* webview ещё не готов */ }
  }
  $('back').disabled = !canBack;
  $('forward').disabled = !canFwd;
  $('loadbar').classList.toggle('on', !!(tab && tab.loading));
  $('reload').classList.toggle('stop', !!(tab && tab.loading));
  refreshErr();
}

// Страница-заглушка вместо пустого белого окна, когда сайт не открылся
function refreshErr() {
  const tab = activeTab();
  const e = tab && !tab.home ? tab.err : null;
  $('errpage').hidden = !e;
  if (!e) return;
  $('errtitle').textContent = e.net ? 'Нет соединения с сайтом' : 'Не удаётся открыть страницу';
  $('errurl').textContent = pretty(e.url || '');
  $('errmsg').textContent = e.net
    ? 'Браузер повторит загрузку сам, как только связь появится.'
    : (e.desc || 'Ошибка загрузки');
}

/* ---------- Поиск ---------- */
function runSearch(raw) {
  const q = raw.trim();
  if (!q) return;
  const tab = activeTab();

  if (looksLikeUrl(q)) { navigateTab(tab, normalizeUrl(q)); return; }

  let list;
  if (mode === 'multi') {
    list = SOURCES.filter((s) => selected.has(s.id));
    if (!list.length) { toast('Выберите хотя бы один источник под строкой поиска'); return; }
    if (list.length > MAX_MULTI) { toast('Выбрано слишком много источников (максимум ' + MAX_MULTI + ')'); return; }
  } else {
    list = [SOURCES.find((s) => s.id === mode)];
  }

  const urls = list.map((s) => buildUrl(s, q));
  warm(urls);
  tab.kicked = false;
  navigateTab(tab, urls[0]);
  for (let i = 1; i < urls.length; i++) createTab(urls[i], false, true);
  switchTab(tab.id);
  if (list.length > 1) toast('Открыто вкладок: ' + list.length);
}

/* ---------- Стартовая страница: источники ---------- */
function renderModeSelect() {
  const sel = $('mode');
  sel.innerHTML = '';
  const multi = document.createElement('option');
  multi.value = 'multi';
  multi.textContent = '★ Выбранные источники';
  sel.appendChild(multi);
  for (const cat of CATS.slice(1)) {
    const g = document.createElement('optgroup');
    g.label = cat;
    for (const s of SOURCES.filter((x) => x.cat === cat)) {
      const o = document.createElement('option');
      o.value = s.id;
      o.textContent = s.name;
      g.appendChild(o);
    }
    sel.appendChild(g);
  }
  sel.value = mode;
}

function updateSrcLabel() {
  const open = !$('srcpanel').hidden;
  const label = mode === 'multi'
    ? 'Источников: ' + selected.size
    : (SOURCES.find((s) => s.id === mode) || { name: '' }).name;
  $('srctoggle').textContent = 'Где искать: ' + label + (open ? ' ▴' : ' ▾');
}

function setMode(m) {
  mode = m;
  store.set('mode', mode);
  $('mode').value = mode;
  updateSrcLabel();
}

function renderCats() {
  const box = $('cats');
  box.innerHTML = '';
  for (const c of CATS) {
    const b = document.createElement('button');
    b.textContent = c;
    b.className = c === currentCat ? 'on' : '';
    b.addEventListener('click', () => { currentCat = c; renderCats(); renderChips(); });
    box.appendChild(b);
  }
}

function renderChips() {
  const box = $('chips');
  box.innerHTML = '';
  for (const s of SOURCES) {
    if (currentCat !== 'Все' && s.cat !== currentCat) continue;
    const c = document.createElement('div');
    c.className = 'chip' + (selected.has(s.id) ? ' sel' : '');
    c.innerHTML = '<span class="dot"></span><span></span>';
    c.lastChild.textContent = s.name;
    c.addEventListener('click', () => {
      if (selected.has(s.id)) selected.delete(s.id); else selected.add(s.id);
      store.set('selected', [...selected]);
      c.classList.toggle('sel');
      if (mode !== 'multi') setMode('multi'); else updateSrcLabel();
    });
    box.appendChild(c);
  }
  updateSrcLabel();
}

/* ---------- Стартовая страница: ярлыки ---------- */
function tileHue(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

// Слои анимации ярлыка (стили и поведение: style.css, tilefx.js)
const TILE_LAYERS =
  '<span class="t-clip">' +
    '<span class="t-glow"></span><span class="t-glow2"></span>' +
    '<span class="t-blob"><i></i></span><span class="t-blob b2"><i></i></span>' +
    '<span class="t-bubbles"></span><span class="t-shine"></span><span class="t-edge"></span><span class="t-rim"></span>' +
  '</span>' +
  '<span class="t-orbit"><i></i></span><span class="t-orbit o2"><i></i></span>';

function makeTileEl(n, hue, iconEl, label, onClick, onRemove) {
  const tw = document.createElement('div');
  tw.className = 'tw';
  tw.style.setProperty('--n', String(n));
  tw.style.setProperty('--h', String(hue));

  const tile = document.createElement('div');
  tile.className = 'tile';
  tile.innerHTML = TILE_LAYERS;

  const nm = document.createElement('div');
  nm.className = 'nm';
  nm.title = label;
  [...label].forEach((chr, i) => {
    const sp = document.createElement('span');
    sp.className = 'ch';
    sp.style.setProperty('--i', String(i));
    sp.textContent = chr;
    nm.appendChild(sp);
  });

  tile.append(iconEl, nm);
  if (onRemove) {
    const rm = document.createElement('button');
    rm.className = 'rm';
    rm.textContent = '\u00d7';
    rm.title = 'Удалить ярлык';
    rm.addEventListener('click', (e) => { e.stopPropagation(); onRemove(); });
    tile.appendChild(rm);
  }
  tw.appendChild(tile);
  tw.addEventListener('click', onClick);
  TileFX.bind(tw);
  return tw;
}

function renderTiles() {
  const box = $('tiles');
  box.innerHTML = '';
  TileFX.reset(box);
  tiles.forEach((tl, i) => {
    const hue = tileHue(tl.name);
    const ic = document.createElement('div');
    ic.className = 'ic';
    ic.style.background = 'linear-gradient(145deg, hsl(' + hue + ',75%,62%), hsl(' + ((hue + 45) % 360) + ',70%,42%))';
    ic.textContent = (tl.name.trim()[0] || '?').toUpperCase();
    const fav = document.createElement('img');
    fav.alt = '';
    fav.src = 'https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(hostOf(tl.url));
    fav.addEventListener('error', () => fav.remove()); // нет значка — остаётся буква
    ic.appendChild(fav);

    const tw = makeTileEl(i, hue, ic, tl.name,
      () => navigateTab(activeTab(), normalizeUrl(tl.url)),
      () => { tiles.splice(i, 1); store.set('tiles', tiles); renderTiles(); });
    tw.addEventListener('pointerenter', () => warm([tl.url]));
    box.appendChild(tw);
  });

  if (tiles.length < MAX_TILES) {
    const ic = document.createElement('div');
    ic.className = 'ic';
    ic.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
    const add = makeTileEl(tiles.length, 205, ic, 'Добавить', () => {
      $('tilename').value = '';
      $('tileurl').value = '';
      openModal('tilemodal');
      $('tilename').focus();
    });
    add.querySelector('.tile').classList.add('add');
    box.appendChild(add);
  }
}

function saveTile() {
  const url = $('tileurl').value.trim();
  if (!url) { toast('Введите адрес сайта'); return; }
  if (!looksLikeUrl(url)) { toast('Это не похоже на адрес сайта'); return; }
  const name = $('tilename').value.trim() || hostOf(url);
  tiles.push({ name, url: normalizeUrl(url) });
  store.set('tiles', tiles);
  closeModal('tilemodal');
  renderTiles();
}

/* ---------- Окна ---------- */
function openModal(id) { $(id).hidden = false; }
function closeModal(id) { $(id).hidden = true; }

/* ---------- Живые обои ---------- */
function renderWpGrid() {
  const grid = $('wpgrid');
  grid.innerHTML = '';
  for (const p of WP.list) {
    const b = document.createElement('button');
    b.className = 'wpcell' + (p.id === wpId ? ' sel' : '');
    b.style.background = p.grad;
    const s = document.createElement('span');
    s.textContent = p.name;
    b.appendChild(s);
    b.addEventListener('click', () => chooseWp(p.id));
    grid.appendChild(b);
  }
}

async function chooseWp(id) {
  const applied = await WP.apply(id);
  if (applied === null) { $('wpinput').click(); return; } // своего файла ещё нет
  wpId = applied;
  store.set('wp', wpId);
  renderWpGrid();
}

function applyDim() {
  $('wpdim').style.opacity = String(wpDim / 100);
  $('dim').value = String(wpDim);
}

async function pickCustomFile(file) {
  if (!file) return;
  if (file.size > 500 * 1024 * 1024) { toast('Файл больше 500 МБ — выберите поменьше'); return; }
  try {
    const applied = await WP.setCustom(file);
    wpId = applied;
    store.set('wp', wpId);
    store.set('wpName', file.name);
    $('wpname').textContent = file.name;
    renderWpGrid();
  } catch {
    toast('Не удалось сохранить файл');
  }
}

async function initWallpaper() {
  WP.onMediaError = () => toast('Не удалось воспроизвести видео. Попробуйте MP4 (H.264) или WebM');
  WP.setFps(wpFps === 60 ? 0 : wpFps);
  $('fps').value = String(wpFps);
  $('wpname').textContent = store.get('wpName', '');
  applyDim();
  let applied = await WP.apply(wpId);
  if (applied === null) applied = await WP.apply('papercut');
  wpId = applied;
  renderWpGrid();
  WP.setVisible(!!(activeTab() && activeTab().home));
}

/* ---------- Музыка ---------- */
function updateMusicUi() {
  const on = Music.isOn();
  $('musicbtn').classList.toggle('on', on);
  $('musicbtn').title = on ? 'Музыка играет. Нажмите, чтобы выключить' : 'Музыка выключена. Нажмите, чтобы включить';
  $('musicon').checked = on;
  const np = $('nowplaying');
  const name = musicMode === 'file' ? (store.get('musicName', '') || 'Свой трек') : '«Сад в Киото»';
  np.hidden = !on;
  np.textContent = '♪ ' + name;
}

function setMusicOn(v) {
  musicOn = v;
  store.set('musicOn', v);
  if (v) Music.start(); else Music.stop();
  updateMusicUi();
}

async function chooseMusicMode(m) {
  const ok = await Music.setMode(m);
  if (!ok) { // своего трека ещё нет — просим выбрать
    document.querySelector('input[name=mmode][value=ambient]').checked = true;
    $('minput').click();
    return;
  }
  musicMode = m;
  store.set('musicMode', m);
  updateMusicUi();
}

async function pickMusicFile(file) {
  if (!file) return;
  if (file.size > 300 * 1024 * 1024) { toast('Файл больше 300 МБ — выберите поменьше'); return; }
  try {
    await Music.setFile(file);
    musicMode = 'file';
    store.set('musicMode', 'file');
    store.set('musicName', file.name);
    $('mname').textContent = file.name;
    document.querySelector('input[name=mmode][value=file]').checked = true;
    if (!musicOn) setMusicOn(true); else updateMusicUi();
  } catch {
    toast('Не удалось сохранить файл');
  }
}

async function initMusic() {
  Music.setVolume(musicVol / 100);
  $('vol').value = String(musicVol);
  $('mname').textContent = store.get('musicName', '');
  if (musicMode === 'file') {
    const ok = await Music.setMode('file');
    if (!ok) { musicMode = 'ambient'; store.set('musicMode', 'ambient'); }
  }
  document.querySelector('input[name=mmode][value=' + musicMode + ']').checked = true;
  Music.onChange = updateMusicUi;
  if (musicOn) Music.start();
  updateMusicUi();
}

/* ---------- Стабильность соединения ---------- */
function scheduleRetry(tab) {
  clearTimeout(tab.retryTimer);
  const f = tab.failed;
  if (!f) return;
  if (f.tries >= RETRY_DELAYS.length) {
    if (tab.id === activeId) toast('Страница не загрузилась. Как только связь появится, загружу её сама');
    return; // дальше ждём восстановления связи (см. onBackOnline)
  }
  const delay = RETRY_DELAYS[f.tries];
  f.tries++;
  if (tab.id === activeId) toast('Нет соединения. Повтор через ' + delay + ' с…');
  tab.retryTimer = setTimeout(() => {
    if (tab.failed && tab.wv) tab.wv.loadURL(tab.failed.url).catch(() => { /* ошибку обработает did-fail-load */ });
  }, delay * 1000);
}

// Связь отслеживает сама система: опросов по сети нет, поэтому ничего не тормозит
function onBackOnline() {
  toast('Соединение восстановлено');
  for (const t of tabs) {
    if (t.failed && t.wv) {
      t.failed.tries = 0;
      clearTimeout(t.retryTimer);
      t.wv.loadURL(t.failed.url).catch(() => { /* см. did-fail-load */ });
    }
  }
}

async function initNetwork() {
  $('netmode').value = netMode;
  $('netmode').addEventListener('change', async (e) => {
    netMode = e.target.value;
    store.set('netMode', netMode);
    try { await window.api.setNet(netMode); } catch { /* ignore */ }
    toast(netMode === 'direct' ? 'Подключение напрямую' : 'Подключение через системный прокси');
  });
  try { await window.api.setNet(netMode); } catch { /* ignore */ }
  window.addEventListener('online', onBackOnline);
  window.addEventListener('offline', () => toast('Нет связи с интернетом. Как только появится, страницы загрузятся сами'));
  // прогреваем соединения с популярными сайтами, пока пользователь выбирает, куда идти
  setTimeout(() => warm(tiles.slice(0, 8).map((t) => t.url)), 1500);
  setTimeout(() => updCheck(true), 8000); // тихая проверка обновлений: если есть, на кнопке загорится точка
}

/* ---------- Обновление по кнопке ---------- */
const updUi = { available: false };
function updSet(text, opts = {}) {
  $('updstate').textContent = text;
  $('updnotes').hidden = !opts.notes;
  $('updnotes').textContent = opts.notes || '';
  $('updinstall').hidden = !opts.install;
  $('updrestart').hidden = !opts.restart;
  $('updinstall').disabled = false;
}
async function updCheck(silent) {
  if (!window.api || !window.api.updateCheck) return;
  if (!silent) updSet('Проверяю…');
  const r = await window.api.updateCheck();
  updUi.available = r.state === 'available';
  $('updbtn').classList.toggle('has', updUi.available);
  if (silent) {
    if (updUi.available) toast('Доступно обновление Velora ' + r.version + '. Нажмите кнопку со стрелкой вниз');
    return;
  }
  if (r.state === 'available') updSet('Доступна новая версия ' + r.version + ' (у вас ' + r.current + ').', { install: true, notes: r.notes });
  else if (r.state === 'latest') updSet('У вас последняя версия.');
  else if (r.state === 'no-url') updSet('Адрес обновлений не указан. Вставьте его ниже: его даёт тот, кто выпускает обновления.');
  else if (r.state === 'bad-url') updSet('Адрес должен начинаться с https://');
  else if (r.state === 'engine') updSet('Для версии ' + r.version + ' нужен новый движок. Скачайте свежий архив браузера.');
  else updSet('Не удалось проверить: ' + (r.message || 'нет связи с сервером обновлений') + '.');
}
async function updOpen() {
  const info = await window.api.updateInfo();
  $('updver').textContent = 'Установлена версия ' + info.current;
  $('updurl').value = info.url || '';
  openModal('updmodal');
  if (info.url) updCheck(false); else updSet('Адрес обновлений не указан. Вставьте его ниже: его даёт тот, кто выпускает обновления.');
}
async function updInstall() {
  $('updinstall').disabled = true;
  updSet('Скачиваю и проверяю файлы…');
  const r = await window.api.updateInstall();
  if (r.ok) {
    $('updbtn').classList.remove('has');
    updSet('Готово: версия ' + r.version + ' установлена. Перезапустите браузер, чтобы она заработала.', { restart: true });
  } else {
    updSet('Не удалось обновить: ' + (r.message || 'ошибка') + '. Прежняя версия не изменена.', { install: true });
  }
}

/* ---------- События ---------- */
function bind() {
  $('back').addEventListener('click', () => { const t = activeTab(); if (t && t.wv && t.wv.canGoBack()) t.wv.goBack(); });
  $('forward').addEventListener('click', () => { const t = activeTab(); if (t && t.wv && t.wv.canGoForward()) t.wv.goForward(); });
  $('reload').addEventListener('click', () => {
    const t = activeTab();
    if (!t || !t.wv) return;
    if (t.loading) t.wv.stop(); else t.wv.reload();
  });
  $('home').addEventListener('click', () => {
    const t = activeTab();
    if (t && t.home) return;
    const existing = tabs.find((x) => x.home);
    if (existing) switchTab(existing.id); else createTab();
  });
  $('newtab').addEventListener('click', () => createTab());
  $('errretry').addEventListener('click', () => {
    const t = activeTab();
    if (!t || !t.wv || !t.err) return;
    if (t.failed) t.failed.tries = 0;
    clearTimeout(t.retryTimer);
    t.wv.loadURL(t.err.url).catch(() => { /* см. did-fail-load */ });
  });
  $('omnibox').addEventListener('keydown', (e) => { if (e.key === 'Enter') runSearch($('omnibox').value); });
  $('omnibox').addEventListener('focus', (e) => e.target.select());
  $('mode').addEventListener('change', (e) => setMode(e.target.value));

  $('homego').addEventListener('click', () => runSearch($('homeinput').value));
  $('homeinput').addEventListener('keydown', (e) => { if (e.key === 'Enter') runSearch($('homeinput').value); });
  $('srctoggle').addEventListener('click', () => { $('srcpanel').hidden = !$('srcpanel').hidden; updateSrcLabel(); });
  $('selall').addEventListener('click', () => {
    SOURCES.filter((s) => currentCat === 'Все' || s.cat === currentCat).forEach((s) => selected.add(s.id));
    store.set('selected', [...selected]);
    if (mode !== 'multi') setMode('multi');
    renderChips();
  });
  $('selnone').addEventListener('click', () => { selected.clear(); store.set('selected', []); renderChips(); });

  $('customize').addEventListener('click', () => { renderWpGrid(); openModal('wpmodal'); });
  $('wpclose').addEventListener('click', () => closeModal('wpmodal'));
  $('wpfile').addEventListener('click', () => $('wpinput').click());
  $('wpinput').addEventListener('change', (e) => { pickCustomFile(e.target.files[0]); e.target.value = ''; });
  $('dim').addEventListener('input', (e) => { wpDim = Number(e.target.value); applyDim(); store.set('wpDim', wpDim); });
  $('glassblur').checked = glassBlur;
  document.body.classList.toggle('blur', glassBlur);
  $('glassblur').addEventListener('change', (e) => {
    glassBlur = e.target.checked;
    store.set('glassBlur', glassBlur);
    document.body.classList.toggle('blur', glassBlur);
  });
  $('fps').addEventListener('change', (e) => { wpFps = Number(e.target.value); store.set('wpFps', wpFps); WP.setFps(wpFps === 60 ? 0 : wpFps); });

  $('musicbtn').addEventListener('click', () => setMusicOn(!Music.isOn()));
  $('musicon').addEventListener('change', (e) => setMusicOn(e.target.checked));
  $('vol').addEventListener('input', (e) => { musicVol = Number(e.target.value); Music.setVolume(musicVol / 100); store.set('musicVol', musicVol); });
  for (const r of document.querySelectorAll('input[name=mmode]')) r.addEventListener('change', (e) => { if (e.target.checked) chooseMusicMode(e.target.value); });
  $('mfile').addEventListener('click', () => $('minput').click());
  $('minput').addEventListener('change', (e) => { pickMusicFile(e.target.files[0]); e.target.value = ''; });

  $('updbtn').addEventListener('click', updOpen);
  $('updclose').addEventListener('click', () => closeModal('updmodal'));
  $('updcheck').addEventListener('click', async () => { await window.api.updateSetUrl($('updurl').value); updCheck(false); });
  $('updinstall').addEventListener('click', updInstall);
  $('updrestart').addEventListener('click', () => window.api.relaunch());
  $('updurl').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('updcheck').click(); });

  $('tilesave').addEventListener('click', saveTile);
  $('tilecancel').addEventListener('click', () => closeModal('tilemodal'));
  $('tileurl').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveTile(); });
  $('tilename').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('tileurl').focus(); });
  for (const m of document.querySelectorAll('.modal')) {
    m.addEventListener('mousedown', (e) => { if (e.target === m) closeModal(m.id); });
  }

  document.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') { for (const m of document.querySelectorAll('.modal')) closeModal(m.id); }
    else if (ctrl && e.key.toLowerCase() === 't') { e.preventDefault(); createTab(); }
    else if (ctrl && e.key.toLowerCase() === 'w') { e.preventDefault(); closeTab(activeId); }
    else if (ctrl && e.key.toLowerCase() === 'l') { e.preventDefault(); $('omnibox').focus(); }
    else if (e.key === 'F5' || (ctrl && e.key.toLowerCase() === 'r')) { e.preventDefault(); const t = activeTab(); if (t && t.wv) t.wv.reload(); }
    else if (ctrl && e.key === 'Tab') {
      e.preventDefault();
      const i = tabs.findIndex((t) => t.id === activeId);
      const n = e.shiftKey ? (i - 1 + tabs.length) % tabs.length : (i + 1) % tabs.length;
      switchTab(tabs[n].id);
    }
  });

  // Ссылки из target=_blank / window.open внутри страниц
  if (window.api && window.api.onOpenTab) window.api.onOpenTab((url) => createTab(url, true));
}

/* ---------- Старт ---------- */
renderModeSelect();
renderCats();
renderChips();
renderTiles();
bind();
createTab();
initWallpaper();
initMusic();
initNetwork();
