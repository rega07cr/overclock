const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const { getSystemStats } = require('./modules/system-booster');
const { applyGameBoost, applyFpsMod, stopGameBoost } = require('./modules/game-boost');

let win = null;
function createWindow() {
  // v1.1: splash animata + finestra mostrata subito.
  win = new BrowserWindow({
    width: 1240, height: 800, minWidth: 1024, minHeight: 680,
    title: 'OVERCLOCK DESKTOP ENGINE v1.5',
    backgroundColor: '#07070f',
    autoHideMenuBar: true,
    show: !process.env.OC_SMOKE,
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Controllo automatico (OC_SMOKE=1): finestra nascosta, legge i valori del monitor live e chiude.
  if (process.env.OC_SMOKE) {
    win.webContents.on('console-message', (_e, level, message) => { if (level >= 2) console.log('[renderer error]', message); });
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      try {
        const r = await win.webContents.executeJavaScript(`JSON.stringify({ cpu: document.getElementById('ltCpu').textContent, ram: document.getElementById('ltRam').textContent, gpu: document.getElementById('ltGpu').textContent, temp: document.getElementById('ltTemp').textContent, clk: document.getElementById('ltClk').textContent, vram: document.getElementById('ltVram').textContent, src: document.getElementById('liveSrc').textContent, snaps: document.querySelectorAll('.snap-row').length, ver: document.getElementById('appVersion').textContent })`);
        console.log('[smoke]', r);
      } catch (e) { console.log('[smoke err]', e.message); }
      app.quit();
    }, 4500));
  }
  win.once('ready-to-show', () => win.show());
}

app.whenReady().then(() => {
  try { require('./modules/persist').reapplyFlag(); } catch {}
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

ipcMain.handle('sys:stats', async () => getSystemStats());
ipcMain.handle('rt:sample', async () => require('./modules/realtime').sample());
ipcMain.handle('snap:list', async () => require('./modules/snapshots').list());
ipcMain.handle('snap:restore-all', async () => require('./modules/snapshots').restoreAll());
ipcMain.handle('snap:restore-one', async (_e, key) => require('./modules/snapshots').restoreOne(key));
ipcMain.handle('sys:run', async (_e, action, mode) => {
  const booster = require('./modules/system-booster');
  const map = {
    'ram': () => booster.ramFlush(),
    'processes': () => booster.freezeBackground(mode),
    'disk': () => booster.diskClean(mode),
    'network': () => booster.networkOptimize(mode),
    'full': () => booster.fullBuff(mode),
    'ram-preview': () => booster.previewRam(),
    'processes-preview': () => booster.previewFreeze(mode),
    'disk-preview': () => booster.previewDisk(mode),
    'network-preview': () => booster.previewNetwork(mode),
    'full-preview': () => booster.previewFull(mode),
    'ram-restore': () => booster.restoreRam(),
    'processes-restore': () => booster.restoreFreeze(),
    'disk-restore': () => booster.restoreDisk(),
    'network-restore': () => booster.restoreNetwork(),
    'full-restore': () => booster.restoreAll()
  };
  if (!map[action]) throw new Error('unknown action');
  return map[action]();
});
ipcMain.handle('tuning:run', async (_e, action, arg) => {
  const tuning = require('./modules/tuning');
  const map = {
    'gpu-info': () => tuning.gpuInfo(),
    'gpu-boost': () => tuning.gpuBoost(typeof arg === 'string' ? arg : undefined),
    'gpu-restore': () => tuning.gpuRestore(arg),
    'gpu-panel': () => tuning.openVendorPanel((arg && arg.vendor) || 'nvidia'),
    'os-oc': () => tuning.osOverclock(typeof arg === 'string' ? arg : undefined),
    'os-restore': () => tuning.osRestore(arg),
    'gpu-preview': () => tuning.previewGpu(typeof arg === 'string' ? arg : undefined),
    'os-preview': () => tuning.previewOs(typeof arg === 'string' ? arg : undefined),
    'font-mode': () => tuning.setFontMode(typeof arg === 'string' ? arg : 'cleartype'),
    'font-preview': () => tuning.previewFont(),
    'appearance-restore': () => tuning.restoreAppearance(),
    'appearance-preview': () => tuning.previewAppearance(),
    'look-option': () => tuning.setLookOption(arg && arg.opt, arg && arg.val),
    'gpu-max': () => tuning.gpuMax(arg),
    'gpu-max-restore': () => tuning.gpuMaxRestore(arg),
    'gpumax-preview': () => tuning.previewGpuMax(arg),
    'cpu-max': () => tuning.cpuMax(),
    'cpu-max-restore': () => tuning.cpuMaxRestore(),
    'cpumax-preview': () => tuning.previewCpuMax(),
    'fps-max': () => tuning.fpsMax(arg),
    'fps-max-restore': () => tuning.fpsMaxRestore(),
    'fpsmax-preview': () => tuning.previewFpsMax(arg),
    'dgpu-pin': () => tuning.dgpuPin(arg),
    'dgpu-restore': () => tuning.dgpuRestore(),
    'power-overlay': () => tuning.powerOverlayBest(),
    'power-overlay-restore': () => tuning.powerOverlayRestore(),
    'startup-list': () => tuning.listStartup(),
    'startup-toggle': () => tuning.toggleStartup(arg.name, arg.enable),
    'is-admin': () => require('./modules/system-booster').isAdmin().then(v => ({ admin: v }))
  };
  if (!map[action]) throw new Error('unknown tuning action');
  return map[action]();
});
ipcMain.handle('game:list', async () => require('./modules/game-boost').PRESETS);
ipcMain.handle('maint:run', async (_e, action) => {
  const maint = require('./modules/maintenance');
  const map = {
    'uninstall-preview': () => maint.previewUninstall(),
    'full-reset': () => maint.fullReset(),
    'uninstall-info': () => maint.findUninstaller(app.getPath('exe')),
    'health': () => maint.healthCheck()
  };
  if (!map[action]) throw new Error('unknown maint action');
  return map[action]();
});
ipcMain.handle('maint:uninstall-app', async () => {
  const maint = require('./modules/maintenance');
  const info = await maint.findUninstaller(app.getPath('exe'));
  if (!info.found) return info;
  const r = await maint.launchUninstaller(info.path);
  if (r.ok) setTimeout(() => app.quit(), 1500);
  return r;
});
ipcMain.handle('game:boost', async (_e, gameId) => applyGameBoost(gameId));
ipcMain.handle('game:mod', async (_e, gameId) => applyFpsMod(gameId));
ipcMain.handle('game:stop', async (_e, gameId) => stopGameBoost(gameId));
ipcMain.handle('game:launch-preview', async (_e, gameId) => require('./modules/game-launcher').previewLaunch(gameId));
ipcMain.handle('game:launch', async (_e, gameId) => require('./modules/game-launcher').launchGame(gameId));
ipcMain.handle('game:launch-stop', async (_e, gameId) => require('./modules/game-launcher').stopLaunch(gameId));
ipcMain.handle('fan:status', async () => require('./modules/fans').fanStatus());
ipcMain.handle('fan:preview', async (_e, mode, pct) => require('./modules/fans').previewFans(mode, pct));
ipcMain.handle('fan:set', async (_e, mode, pct) => require('./modules/fans').setFanMode(mode, pct));
ipcMain.handle('fan:reset', async () => require('./modules/fans').resetFans());
ipcMain.handle('fan:open-vendor', async () => require('./modules/fans').launchVendorApp());
ipcMain.handle('nvidia:run', async (_e, action, arg) => {
  const nv = require('./modules/nvidia');
  const map = {
    status: () => nv.status(),
    guide: () => nv.guide(),
    panel: () => nv.openPanel(),
    apply: () => nv.applyMax(arg || {}),
    reset: () => nv.restore(),
    'profile-status': () => require('./modules/nvprofile').status(),
    'profile-apply': () => require('./modules/nvprofile').apply(arg || {}),
    'profile-reset': () => require('./modules/nvprofile').reset(),
    checklist: () => require('./modules/nvprofile').checklist()
  };
  if (!map[action]) throw new Error('unknown nvidia action');
  return map[action]();
});
ipcMain.handle('hw:profile', async () => require('./modules/hardware').hardwareProfile());
ipcMain.handle('game:estimate', async (_e, gameId) => {
  const h = require('./modules/hardware');
  return h.estimateFps(gameId, await h.hardwareProfile());
});
ipcMain.handle('shell:open', async (_e, url) => shell.openExternal(url));
