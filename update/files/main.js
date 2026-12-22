const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const fsp = fs.promises;

// Внутренние имена оставлены прежними, чтобы входы на сайты и настройки не пропали при переименовании
const PARTITION = 'persist:omnisearch';
let win;

app.setPath('userData', path.join(app.getPath('appData'), 'OmniSearch'));

// Ускорение: графика на видеокарте, без замедления свёрнутых и перекрытых окон
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

// 'direct' — прямое подключение с этого ПК, без прокси; 'system' — как в настройках Windows
async function applyNetMode(mode) {
  const m = mode === 'system' ? 'system' : 'direct';
  const ses = session.fromPartition(PARTITION);
  await ses.setProxy(m === 'direct' ? { mode: 'direct' } : { mode: 'system' });
  await ses.closeAllConnections();
  return m;
}

ipcMain.handle('set-net', (_e, mode) => applyNetMode(mode));

// Заранее открываем соединение с сайтом (DNS, TCP, TLS): страница потом открывается заметно быстрее
ipcMain.on('preconnect', (_e, urls) => {
  if (!Array.isArray(urls)) return;
  const ses = session.fromPartition(PARTITION);
  for (const u of urls.slice(0, 20)) {
    try {
      const url = new URL(String(u));
      if (url.protocol === 'https:' || url.protocol === 'http:') ses.preconnect({ url: url.origin, numSockets: 2 });
    } catch { /* некорректный адрес */ }
  }
});

/* ---------- Обновление по кнопке ----------
 * Браузер скачивает с адреса обновлений файл manifest.json (версия и контрольные суммы файлов) и сами файлы программы,
 * проверяет суммы и заменяет только изменившиеся файлы. Движок (Electron) не меняется, поэтому обновление занимает секунды.
 */
const APP_DIR = app.getAppPath();                                     // runtime\resources\app: то, что сейчас запущено
const ROOT_APP_DIR = path.resolve(APP_DIR, '..', '..', '..', 'app');  // папка app рядом со start.bat (копируется при каждом запуске)
const cfgFile = () => path.join(app.getPath('userData'), 'update-config.json');
const readCfg = () => { try { return JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch { return {}; } };
const defaultUrl = () => { try { return String(JSON.parse(fs.readFileSync(path.join(APP_DIR, 'update.json'), 'utf8')).url || ''); } catch { return ''; } };
const updateBase = () => String(readCfg().url || defaultUrl() || '').trim().replace(/\/+$/, '');
// Только https; обычный http разрешён лишь для проверки на этом же компьютере
const validBase = (u) => {
  try { const x = new URL(u); return x.protocol === 'https:' || (x.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(x.hostname)); } catch { return false; }
};
const cmpVer = (a, b) => {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
};
let installedVersion = '';
const curVersion = () => (installedVersion && cmpVer(installedVersion, app.getVersion()) > 0 ? installedVersion : app.getVersion());
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
async function sha256File(p) { try { return sha256(await fsp.readFile(p)); } catch { return ''; } }

async function getBuf(url) {
  const r = await session.fromPartition(PARTITION).fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'Cache-Control': 'no-cache' } });
  if (!r.ok) throw new Error('Сервер ответил ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}

async function loadManifest() {
  const base = updateBase();
  if (!base) return { state: 'no-url' };
  if (!validBase(base)) return { state: 'bad-url' };
  const m = JSON.parse((await getBuf(base + '/manifest.json?t=' + Date.now())).toString('utf8'));
  if (typeof m.version !== 'string' || !Array.isArray(m.files) || !m.files.length) throw new Error('Файл manifest.json повреждён');
  for (const f of m.files) {
    if (!/^[A-Za-z0-9._-]+$/.test(String(f.path)) || f.path === 'update.json' || !/^[0-9a-f]{64}$/.test(String(f.sha256))) throw new Error('В manifest.json недопустимый файл: ' + f.path);
  }
  return { base, m };
}

ipcMain.handle('update-info', () => ({ current: curVersion(), url: updateBase() }));
ipcMain.handle('update-set-url', (_e, url) => {
  try { fs.writeFileSync(cfgFile(), JSON.stringify({ url: String(url || '').trim() })); return true; } catch { return false; }
});

ipcMain.handle('update-check', async () => {
  try {
    const r = await loadManifest();
    if (r.state) return r;
    const current = curVersion();
    if (cmpVer(r.m.version, current) <= 0) return { state: 'latest', current, version: r.m.version };
    if (r.m.minElectron && cmpVer(process.versions.electron, r.m.minElectron) < 0) return { state: 'engine', current, version: r.m.version };
    return { state: 'available', current, version: r.m.version, notes: String(r.m.notes || '') };
  } catch (e) {
    return { state: 'error', message: String((e && e.message) || e) };
  }
});

ipcMain.handle('update-install', async () => {
  let tmp = '';
  try {
    const r = await loadManifest();
    if (r.state) return { ok: false, message: 'Адрес обновлений не настроен' };
    if (cmpVer(r.m.version, curVersion()) <= 0) return { ok: false, message: 'У вас уже последняя версия' };

    // 1. Что изменилось: сравниваем контрольные суммы с тем, что уже стоит
    const todo = [];
    for (const f of r.m.files) if ((await sha256File(path.join(APP_DIR, f.path))) !== f.sha256) todo.push(f);
    if (!todo.length) return { ok: false, message: 'Нечего обновлять' };

    // 2. Скачиваем всё во временную папку и проверяем суммы; в программе пока ничего не меняется
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'velora-upd-'));
    for (const f of todo) {
      const buf = await getBuf(r.base + '/files/' + f.path + '?t=' + Date.now());
      if (sha256(buf) !== f.sha256) throw new Error('Файл ' + f.path + ' скачан с ошибкой. Попробуйте ещё раз');
      await fsp.writeFile(path.join(tmp, f.path), buf);
    }

    // 3. Копия старых файлов на случай сбоя, затем замена; package.json (номер версии) — последним
    const targets = [APP_DIR];
    if (ROOT_APP_DIR !== APP_DIR && fs.existsSync(ROOT_APP_DIR)) targets.push(ROOT_APP_DIR);
    const backup = path.join(app.getPath('userData'), 'update-backup');
    await fsp.rm(backup, { recursive: true, force: true });
    const order = todo.filter((f) => f.path !== 'package.json').concat(todo.filter((f) => f.path === 'package.json'));
    const done = [];
    try {
      for (const [ti, dir] of targets.entries()) {
        await fsp.mkdir(path.join(backup, String(ti)), { recursive: true });
        for (const f of order) {
          const dst = path.join(dir, f.path);
          const had = fs.existsSync(dst);
          if (had) await fsp.copyFile(dst, path.join(backup, String(ti), f.path));
          await fsp.copyFile(path.join(tmp, f.path), dst + '.new');
          await fsp.rename(dst + '.new', dst);
          done.push({ ti, dst, name: f.path, had });
        }
      }
    } catch (err) {
      for (const d of done.reverse()) { // откат
        try { if (d.had) await fsp.copyFile(path.join(backup, String(d.ti), d.name), d.dst); else await fsp.rm(d.dst, { force: true }); } catch { /* ничего не поделать */ }
      }
      throw err;
    }
    installedVersion = r.m.version;
    return { ok: true, version: r.m.version, changed: todo.length };
  } catch (e) {
    return { ok: false, message: String((e && e.message) || e) };
  } finally {
    if (tmp) fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
});

ipcMain.on('relaunch', () => { app.relaunch(); app.exit(0); });

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 760,
    minHeight: 520,
    title: 'Velora',
    backgroundColor: '#070912',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
      autoplayPolicy: 'no-user-gesture-required', // фоновая музыка стартует сразу при запуске
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => win.show()); // без белой вспышки при запуске
  win.loadFile('index.html');
}

// Ссылки, которые сайты открывают в новом окне, превращаем во вкладки
app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      if (win && !win.isDestroyed()) win.webContents.send('open-tab', url);
      return { action: 'deny' };
    });
  }
});

app.whenReady().then(async () => {
  try { app.configureHostResolver({ enableBuiltInResolver: true, secureDnsMode: 'off' }); } catch { /* старая версия */ } // быстрый DNS без проверок DoH
  await applyNetMode('direct'); // по умолчанию — напрямую, ещё до загрузки любых страниц
  try { session.fromPartition(PARTITION).setSpellCheckerEnabled(false); } catch { /* не критично */ }
  createWindow();
});
app.on('window-all-closed', () => app.quit());
