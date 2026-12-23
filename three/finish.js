// THROWAWAY TEST CODE for R01. Finishes the restore test (V12) in an empty copy. Made-up data only.
// Safari can run this file before app.js has finished starting, so wait for it.
for (let i = 0; i < 1500 && !window.T; i++) await new Promise(r => setTimeout(r, 20));
if (!window.T) throw new Error('app.js did not start');
const T = window.T, c = T.core, $ = id => document.getElementById(id);
const act = (id, out, fn) => { $(id).onclick = async () => { $(id).disabled = true; $(out).textContent = 'Working…'; try { $(out).textContent = await fn(); } catch (e) { $(out).textContent = 'Failed: ' + (e.message ?? e); } $(id).disabled = false; }; };
const codeOf = async recs => (await c.sha(c.canon([...recs].sort((a, b) => a.id < b.id ? -1 : 1)))).slice(0, 8).toUpperCase().replace(/(.{4})/, '$1-');

$('ptinfo').textContent = `Opened in ${T.readyMs} ms. Home Screen app: ${navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'yes' : 'no'}.`;
const chosen = async () => { const o = {}, k = $('key').value.trim(); for (const f of $('files').files) { const b = new Uint8Array(await f.arrayBuffer()), p = await c.readFile(b, k || null); o[p.type] = { b, p }; } if (!o.snapshot || !o.deletions || !o.photos) throw new Error('choose all three files and enter the key again'); return { o, k }; };
act('fin', 'finout', async () => {
  const { o } = await chosen(); if (T.s.review.size) throw new Error('answer the review question near the top first'); if (!T.s.recs.size) throw new Error('nothing has been restored yet');
  const got = await c.unpackPhotos(T.s, o.photos.p); await T.st.save(T.db, got.map(([id, b]) => ['blobs', id, b]), c.metaOf(T.s)); await T.reload();       // read everything back from storage
  let pics = 0; for (const r of T.s.recs.values()) if (r.kind === 'photo') { const b = await T.st.blob(T.db, r.id); if (b && await c.sha(b) === r.sha) pics++; }
  const was = o.snapshot.p.recs.filter(r => r.name === 'Deleted on purpose').length, back = [...T.s.recs.values()].filter(r => r.name === 'Deleted on purpose').length, want = o.photos.p.list.length;
  const good = was > 0 && !back && pics === want && want > 0 && T.s.recs.size === o.snapshot.p.recs.length - was;
  return `${good ? 'PASS' : 'NOT COMPLETE'}: ${T.s.recs.size} entries and ${pics} of ${want} pictures restored. Deleted item in the backup: ${was}. Came back: ${back}. Check code: ${await codeOf(T.s.recs.values())}. It must match the code in Test one.`;
});
const stored = async () => { const s = await T.st.load(T.db); return c.sha(c.canon([[...s.recs.values()], [...s.review.values()], [...s.dels.values()], (await T.st.blobKeys(T.db)).length])); };
act('badf', 'badout', async () => {
  const { o, k } = await chosen(), before = await stored(), R = [], t = (n, v) => R.push([n, !!v]);
  const refused = async (b, key, why) => { try { await c.planRestore([await c.readFile(b, key)]); return false; } catch (e) { return why.test(e.message); } };
  const b = o.snapshot.b, flip = b.slice(); flip[b.length >> 1] ^= 1; const other = await c.newKey();
  t('wrong key', await refused(b, other.secret, /wrong key/)); t('no key', await refused(b, null, /needs a key/)); t('mistyped key', await refused(b, k.slice(0, -1), /mistyped/));
  t('cut-off file', await refused(b.slice(0, b.length >> 1), k, /damaged|cut off/)); t('changed file', await refused(flip, k, /damaged|cut off/));
  const hidden = async (fs, status) => { const p = await c.planRestore(fs), s = await c.finishRestore(p); return p.status === status && s.recs.size === 0 && c.totals(s).sets === 0 && s.review.size > 0; }, fresh = async x => c.readFile(x.b, k);
  t('list missing', await hidden([await fresh(o.snapshot)], 'missing'));
  const dl = await fresh(o.deletions); dl.list = structuredClone(dl.list); dl.list.at(-1).at = 'changed'; t('list damaged', await hidden([await fresh(o.snapshot), dl], 'damaged'));
  const e = new c.Engine(c.empty()), a1 = await e.log({ kind: 'set', name: 'a', load: 10, reps: 5 }), a2 = await e.log({ kind: 'set', name: 'b', load: 20, reps: 5 }); await e.log({ kind: 'set', name: 'c', load: 30, reps: 5 }); await e.del(a1); const oldList = await c.delList(e.s); await e.del(a2);
  t('list too old', await hidden([await c.snapshot(e.s).then(async s => { const { sum, ...r } = s; return { ...r, dels: r.dels.slice(0, 1), counts: r.counts }; }), oldList], 'outdated'));
  const { sum, ...sn } = await c.snapshot(e.s), { review, rv, ...v1 } = sn; v1.format = 1; v1.recs = v1.recs.map(({ load, ...r }) => ({ ...r, weight: load })); v1.sum = await c.sha(c.canon(v1));
  const up = await c.readFile(new TextEncoder().encode(c.canon(v1)), null); t('older format', up.format === 2 && up.recs[0].load === 30 && (await c.planRestore([up])).state.recs.size === 1);
  await T.reload(); t('stored data unchanged', before === await stored());
  const bad = R.filter(x => !x[1]).map(x => x[0]); return bad.length ? `PROBLEM: ${bad.join(', ')}.` : `PASS: all ${R.length} checks. ${R.map(x => x[0]).join(', ')}.`;
});
