// realtime.js — statistiche reali e continue. Nessun numero casuale, nessuna stima finta.
// Fonti: os.cpus() (CPU), os.freemem/totalmem (RAM), nvidia-smi (GPU), fs.statfsSync (disco),
// WMI di LibreHardwareMonitor per la temperatura CPU (Windows non la espone con API standard).
// Dove il dato non esiste davvero, si restituisce null: la UI mostra "n/d".
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');

let prevCpu = null;
let gpuCache = { at: 0, data: null };
let gpuBusy = false;
let tempCache = { at: 0, v: null };

function cpuTimes() {
  const c = os.cpus();
  let idle = 0, total = 0;
  for (const x of c) {
    for (const k in x.times) total += x.times[k];
    idle += x.times.idle;
  }
  return { idle, total };
}
function cpuPct() {
  const cur = cpuTimes();
  if (!prevCpu) { prevCpu = cur; return null; }
  const dt = cur.total - prevCpu.total, di = cur.idle - prevCpu.idle;
  prevCpu = cur;
  if (dt <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((1 - di / dt) * 100)));
}
function ram() {
  const total = os.totalmem(), free = os.freemem();
  return {
    totalGB: +(total / 1073741824).toFixed(1),
    usedGB: +((total - free) / 1073741824).toFixed(1),
    pct: Math.round((1 - free / total) * 100)
  };
}
function disk() {
  try {
    const st = fs.statfsSync(os.platform() === 'win32' ? 'C:' : '/');
    const totalGB = +(st.blocks * st.bsize / 1073741824).toFixed(1);
    const freeGB = +(st.bavail * st.bsize / 1073741824).toFixed(1);
    if (!isFinite(totalGB) || totalGB <= 0) return null;
    return { totalGB, freeGB, pct: Math.round((1 - freeGB / totalGB) * 100) };
  } catch { return null; }
}
const num = v => { const n = parseFloat(v); return isFinite(n) ? n : null; };

function gpuQuery() {
  return new Promise(res => {
    execFile('nvidia-smi', [
      '--query-gpu=name,temperature.gpu,utilization.gpu,memory.used,memory.total,clocks.current.graphics,clocks.current.memory,fan.speed,power.draw',
      '--format=csv,noheader,nounits'
    ], { timeout: 2500, windowsHide: true }, (err, out) => {
      if (err) return res({ available: false });
      const p = String(out).split('\n').filter(Boolean)[0];
      if (!p) return res({ available: false });
      const f = p.split(',').map(s => s.trim());
      res({
        available: true,
        name: f[0] || 'NVIDIA',
        tempC: num(f[1]),
        utilPct: num(f[2]),
        vramUsedMB: num(f[3]),
        vramTotalMB: num(f[4]),
        clockMHz: num(f[5]),
        memClockMHz: num(f[6]),
        fanPct: num(f[7]),
        powerW: num(f[8])
      });
    });
  });
}
async function gpu() {
  if (os.platform() !== 'win32') return { available: false };
  const now = Date.now();
  if (gpuCache.data && now - gpuCache.at < 900) return gpuCache.data;
  if (gpuBusy) return gpuCache.data || { available: false };
  gpuBusy = true;
  try {
    gpuCache = { at: Date.now(), data: await gpuQuery() };
  } catch {
    gpuCache = { at: Date.now(), data: { available: false } };
  } finally { gpuBusy = false; }
  return gpuCache.data;
}

// Temperatura CPU: solo se un sensore reale la espone (LibreHardwareMonitor / OpenHardwareMonitor).
function cpuTemp() {
  if (os.platform() !== 'win32') return Promise.resolve(null);
  if (Date.now() - tempCache.at < 4000) return Promise.resolve(tempCache.v);
  tempCache.at = Date.now();
  return new Promise(res => {
    const script = "$s=Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -ErrorAction SilentlyContinue | Where-Object {$_.SensorType -eq 'Temperature' -and $_.Name -match 'CPU|Package'} | Select-Object -First 1 -ExpandProperty Value; if($s){[math]::Round($s)}";
    execFile('powershell', ['-NoProfile', '-Command', script], { timeout: 3000, windowsHide: true }, (err, out) => {
      const n = err ? null : num(out);
      tempCache.v = (n === null || n <= 0 || n > 130) ? null : Math.round(n);
      res(tempCache.v);
    });
  });
}

async function sample() {
  const [g, t] = await Promise.all([gpu(), cpuTemp()]);
  return {
    t: Date.now(),
    cpu: { pct: cpuPct(), cores: os.cpus().length, tempC: t },
    ram: ram(),
    gpu: g,
    disk: disk(),
    uptimeMin: Math.round(os.uptime() / 60),
    boost: !!global.__fpsBoost
  };
}

module.exports = { sample };
