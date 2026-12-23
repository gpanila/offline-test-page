// THROWAWAY TEST CODE for R01. Phone storage test (V08). Made-up data that can be worked out again, so every value can be checked.
// Safari can run this file before app.js has finished starting, even through an import, so wait for it.
for (let i = 0; i < 1500 && !window.T; i++) await new Promise(r => setTimeout(r, 20));
if (!window.T) { document.getElementById('ptinfo').textContent = 'The page did not start. Close it and open it again.'; throw new Error('app.js did not start'); }
const T = window.T, $ = id => document.getElementById(id), N = 5000, P = 20, SIZE = 200000, T0 = Date.parse('2026-01-01T00:00:00Z');
const rec = i => ({ id: 'pt-' + i, kind: 'set', at: T0 - i * 6e5, name: 'Made-up ' + i % 40, load: i % 90, reps: 1 + i % 12 });
const pic = n => { const b = new Uint8Array(SIZE); let x = 1234567 + n * 7919; for (let i = 0; i < SIZE; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; b[i] = x; } return b; };
const info = async () => { $('ptinfo').textContent = `Opened in ${T.readyMs} ms. Home Screen app: ${navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'yes' : 'no'}. Offline copy ready: ${navigator.serviceWorker?.controller ? 'yes' : 'not yet'}. Phone agreed to keep data: ${await navigator.storage.persisted() ? 'yes' : 'no'}.`; };
const act = (id, fn) => { $(id).onclick = async () => { $(id).disabled = true; $('ptout').textContent = 'Working…'; try { $('ptout').textContent = await fn(); } catch (e) { $('ptout').textContent = 'Failed: ' + (e.message ?? e); } $(id).disabled = false; await info(); }; };
act('ptask', async () => await navigator.storage.persist() ? 'The phone agreed.' : 'The phone said no. This is only a warning.');
act('ptfill', async () => {
  const l = [], bl = []; for (let i = 0; i < N; i++) l.push(rec(i));
  for (let i = 0; i < P; i++) { const b = pic(i), id = 'pt-pic-' + i; l.push({ id, kind: 'photo', at: T0, sha: await T.core.sha(b) }); bl.push([id, b]); }
  await T.e.logMany(l, bl); await T.draw(); return `Saved ${N} entries and ${P} pictures at ${new Date().toLocaleString()}.`;
});
act('ptcheck', async () => {
  await T.reload(); let good = 0, pics = 0; for (let i = 0; i < N; i++) { const r = T.s.recs.get('pt-' + i); if (r && T.core.canon(r) === T.core.canon(rec(i))) good++; }
  for (let i = 0; i < P; i++) { const b = await T.st.blob(T.db, 'pt-pic-' + i); if (b && await T.core.sha(b) === await T.core.sha(pic(i))) pics++; }
  return `${good === N && pics === P ? 'PASS' : 'NOT COMPLETE'}: ${good} of ${N} entries and ${pics} of ${P} pictures are exactly right. Checked ${new Date().toLocaleString()}.`;
});
await info(); navigator.serviceWorker?.addEventListener('controllerchange', info);
