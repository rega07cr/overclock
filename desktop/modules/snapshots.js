// snapshots.js — registro unico dei salvataggi ("com'era prima") e ripristino totale.
// Le modifiche sono permanenti, ma ogni chiave toccata è salvata in ~/.overclock/overclock-snaps.json
// con il valore precedente: da qui si vede cosa è stato cambiato e si torna indietro.
const persist = require('./persist');

const LABELS = {
  gpu: 'GPU driver boost',
  os: 'Overclock sistema',
  font: 'Testo Windows',
  appearance: 'Aspetto standard',
  'appearance-opts': 'Trasparenza / animazioni / menu / tema',
  gpumax: 'GPU MAX',
  cpumax: 'CPU MAX',
  'fpsmax-ui': 'FPS MAX: UI senza animazioni',
  dgpu: 'GPU dedicata per gioco',
  poweroverlay: 'Modalità alimentazione',
  nvprofile: 'Profilo 3D NVIDIA',
  nvidia: 'NVIDIA power limit / clock',
  fans: 'Ventole',
  processes: 'Priorità processi (vecchia versione)'
};

function countItems(snap) {
  if (!snap || typeof snap !== 'object') return 0;
  if (Array.isArray(snap.regs)) return snap.regs.length + (snap.power ? 1 : 0);
  if (Array.isArray(snap.prev)) return snap.prev.length;
  return Math.max(1, Object.keys(snap).length);
}

function list() {
  const all = persist.loadSnaps();
  return Object.keys(all).map(key => {
    const rec = all[key] || {};
    return { key, label: LABELS[key] || key, when: rec.when || null, items: countItems(rec.snap) };
  }).filter(it => LABELS[it.key] || it.items > 0)
    .sort((a, b) => String(b.when).localeCompare(String(a.when)));
}

async function restoreOne(key) {
  const all = persist.loadSnaps();
  if (!key || !all[key]) return { ok: false, out: 'Nessun salvataggio per ' + key };
  try {
    let r;
    if (key === 'poweroverlay') r = await require('./tuning').powerOverlayRestore();
    else if (key === 'nvprofile') r = await require('./nvprofile').reset();
    else if (key === 'nvidia') r = await require('./nvidia').restore();
    else if (key === 'fans') r = await require('./fans').resetFans();
    else r = await require('./tuning').restoreSnapKey(key);
    return { ok: r.ok !== false, out: r.out };
  } catch (e) {
    return { ok: false, out: e.message };
  }
}

async function restoreAll() {
  const all = persist.loadSnaps();
  const keys = Object.keys(all);
  if (!keys.length) return { ok: true, out: '↩ Nessun salvataggio salvato: non c’è nulla da ripristinare.' };
  const log = [`↩ RIPRISTINO TOTALE — rimetto il PC come prima (${keys.length} salvataggi)`];
  const t = require('./tuning');
  try { const r = await require('./system-booster').restoreAll(); log.push('• Sistema/rete: ' + String(r.out || '').split('\n')[0]); } catch (e) { log.push('• Sistema: ' + e.message); }

  // Ordine: prima la UI, poi GPU/CPU/sistema, poi aspetto e testo.
  for (const key of ['fpsmax-ui', 'gpumax', 'cpumax', 'gpu', 'os', 'dgpu', 'processes', 'appearance-opts', 'appearance', 'font']) {
    if (!all[key]) continue;
    try { const r = await t.restoreSnapKey(key); log.push('• ' + (LABELS[key] || key) + ': ' + String(r.out || '').split('\n')[0]); }
    catch (e) { log.push('• ' + (LABELS[key] || key) + ': ' + e.message); }
  }
  if (all.poweroverlay) {
    try { const r = await t.powerOverlayRestore(); log.push('• Modalità alimentazione: ' + String(r.out || '').split('\n')[0]); }
    catch (e) { log.push('• Alimentazione: ' + e.message); }
  }
  if (all.nvprofile) {
    try { const r = await require('./nvprofile').reset(); log.push('• Profilo 3D NVIDIA: ' + String(r.out || '').split('\n')[0]); }
    catch (e) { log.push('• Profilo NVIDIA: ' + e.message); }
  }
  if (all.nvidia) {
    try { const r = await require('./nvidia').restore(); log.push('• NVIDIA: ' + String(r.out || '').split('\n')[0]); }
    catch (e) { log.push('• NVIDIA: ' + e.message); }
  }
  if (all.fans) {
    try { const r = await require('./fans').resetFans(); log.push('• Ventole: ' + String(r.out || '').split('\n')[0]); }
    catch (e) { log.push('• Ventole: ' + e.message); }
  }
  try { persist.markRestored(); } catch { /* */ }
  log.push('ℹ Chiudi e riapri le app (o riavvia il PC) per vedere ogni effetto annullato.');
  return { ok: true, out: log.join('\n') };
}

module.exports = { list, restoreOne, restoreAll };
