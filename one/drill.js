// THROWAWAY TEST CODE for R01. V09 (quit during a save) and the files for V12 (restore). Made-up data only.
// Safari can run this file before app.js has finished starting, so wait for it.
for (let i = 0; i < 1500 && !window.T; i++) await new Promise(r => setTimeout(r, 20));
if (!window.T) throw new Error('app.js did not start');
const T = window.T, c = T.core, $ = id => document.getElementById(id);
const act = (id, out, fn) => { $(id).onclick = async () => { $(id).disabled = true; $(out).textContent = 'Working…'; try { $(out).textContent = await fn(); } catch (e) { $(out).textContent = 'Failed: ' + (e.message ?? e); } $(id).disabled = false; }; };
const codeOf = async recs => (await c.sha(c.canon([...recs].sort((a, b) => a.id < b.id ? -1 : 1)))).slice(0, 8).toUpperCase().replace(/(.{4})/, '$1-');

// ----- quit during a save: one entry plus one 50 kB picture per save, both or neither must survive -----
// The count of confirmed saves is kept in a separate database, so a loss in the main one still shows. The number on screen is the last witness.
const SZ = 50000, W = await new Promise((y, n) => { const r = indexedDB.open('fhq-witness' + new URL('.', location.href).pathname, 1); r.onupgradeneeded = () => r.result.createObjectStore('w'); r.onsuccess = () => y(r.result); r.onerror = () => n(r.error); });
const mem = () => new Promise((y, n) => { const r = W.transaction('w').objectStore('w').get('m'); r.onsuccess = () => y(r.result ?? { quits: 0, done: 0, lost: 0, bad: 0, run: false }); r.onerror = () => n(r.error); });
const put = m => new Promise((y, n) => { const x = W.transaction('w', 'readwrite', { durability: 'strict' }); x.objectStore('w').put(m, 'm'); x.oncomplete = y; x.onabort = x.onerror = () => n(x.error); });
const bytes = n => { const b = new Uint8Array(SZ); let x = 7654321 + n * 7919; for (let i = 0; i < SZ; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; b[i] = x; } return b; };
const nums = () => [...T.s.recs.keys()].filter(k => k.startsWith('kl-')).map(k => +k.slice(3)).sort((a, b) => a - b);
let going = false;
async function review() {
  const m = await mem(), have = nums(), pics = new Set((await T.st.blobKeys(T.db)).filter(k => String(k).startsWith('kl-')));
  let bad = pics.size === have.length ? 0 : Math.abs(pics.size - have.length); have.forEach((n, i) => { if (n !== i + 1 || !pics.has('kl-' + n)) bad++; });
  for (const n of have.slice(-200)) if (await c.sha(await T.st.blob(T.db, 'kl-' + n) ?? new Uint8Array()) !== T.s.recs.get('kl-' + n).sha) bad++;
  if (m.run) { m.quits++; m.run = false; } m.lost = Math.max(m.lost, m.done - have.length); m.bad = Math.max(m.bad, bad); await put(m);
  $('klinfo').textContent = m.quits || have.length || m.bad ? `${m.lost || m.bad ? 'PROBLEM' : 'PASS'}: ${m.quits} quits while saving. ${m.done} saves were confirmed and ${have.length} are stored. Lost: ${m.lost}. Half-saved: ${m.bad}.` : 'Not started. Tap the button, then quit the app while the number is going up.';
}
$('klgo').onclick = async () => {
  if (going) { going = false; return; } going = true; $('klgo').textContent = 'Stop'; const m = await mem(); m.run = true; await put(m); let n = nums().length; const until = Date.now() + 60000;
  try { while (going && Date.now() < until) { n++; const b = bytes(n); await T.e.log({ id: 'kl-' + n, kind: 'savetest', sha: await c.sha(b) }, b); m.done = n; await put(m); $('klout').textContent = `Saving… ${n} confirmed. Quit the app now.`; }
    $('klout').textContent = 'Stopped without a quit, so this round does not count.'; } catch (e) { $('klout').textContent = 'Failed: ' + (e.message ?? e); }
  m.run = false; await put(m); going = false; $('klgo').textContent = 'Start saving non-stop';
};
// ----- restore files: encrypted backup, then a deletion, then the deletion list and the pictures -----
let files = [], key = '';
act('mkfiles', 'mkout', async () => {
  if (going) throw new Error('stop the saving first'); if (!T.s.recs.has('pt-0')) throw new Error('fill with made-up data first');
  const k = await c.newKey(), id = 'gone-' + c.uid(), enc = async p => c.seal(await p, [k.pub]);
  await T.e.log({ id, kind: 'set', name: 'Deleted on purpose', load: 1, reps: 1 }); const backup = await enc(c.snapshot(T.s)); await T.e.del(id); const list = await enc(c.delList(T.s));
  const items = []; for (const r of T.s.recs.values()) if (r.kind === 'photo') items.push([r.id, await T.st.blob(T.db, r.id)]);
  const pics = await enc(c.photoPack(T.s, items)); key = k.secret;
  files = [['1-backup.bin', backup], ['2-deletions.bin', list], ['3-pictures.bin', pics]].map(([n, b]) => new File([b], n, { type: 'application/octet-stream' }));
  $('mkkey').textContent = key; $('mkcode').textContent = await codeOf(T.s.recs.values());
  $('mklinks').replaceChildren(...files.map(f => { const li = document.createElement('li'), a = document.createElement('a'); a.textContent = f.name; a.download = f.name; a.href = URL.createObjectURL(f); li.append(a); return li; }));
  $('mkbox').hidden = false; await T.draw(); return `Made 3 files with ${T.s.recs.size} entries and ${items.length} pictures. Now copy the key and save the files.`;
});
act('mkcopy', 'mkout', async () => { await navigator.clipboard.writeText(key); return 'Key copied.'; });
act('mkshare', 'mkout', async () => { if (!navigator.canShare?.({ files })) throw new Error('this phone will not share the files here. Use the links below'); await navigator.share({ files }); return 'Files handed over. Check that all three are in the Files app.'; });
await review();
