// THROWAWAY TEST CODE for R01. Made-up data only.
import * as core from './core.js'; import * as st from './store.js';
const REL = Number('1') || 1, $ = id => document.getElementById(id), t0 = performance.timeOrigin;
let db = await st.openDB(REL, 'fhq-test' + new URL('.', location.href).pathname), state = await st.load(db); if (!state) { state = core.empty(); await st.replaceAll(db, state); }
let eng; const attach = s => { state = s; eng = new core.Engine(s, (ops, meta) => st.save(db, ops, meta)); }; attach(state);
let copied = Number(localStorage.getItem('copied') ?? 0);
const el = (tag, text, on) => { const e = document.createElement(tag); e.textContent = text; if (on) e.onclick = on; return e; };
const today = () => new Date().toDateString();
const attempt = fn => async (...a) => { $('msg').textContent = 'Working…'; try { await fn(...a); } catch (e) { $('msg').textContent = 'NOT saved. ' + String(e.message ?? e); if (eng.broken) attach(await st.load(db)); } await draw(); };
async function draw() {
  const t = core.totals(state), mine = [...state.recs.values()].filter(r => ['set', 'food'].includes(r.kind) && new Date(r.at).toDateString() === today()).sort((a, b) => b.at - a.at);
  $('totals').textContent = `${t.sets} sets, ${t.volume} kg, ${t.kcal} kcal, ${t.workouts} workouts, ${t.steps} steps`;
  $('held').textContent = state.held.size ? `${state.held.size} waiting for you` : '';
  $('list').replaceChildren(...mine.slice(0, 40).map(r => { const li = el('li', r.kind === 'set' ? `${r.name}: ${r.load} kg × ${r.reps} ` : `${r.name}: ${r.kcal} kcal `); li.append(el('button', 'Delete', attempt(async () => { await eng.del(r.id); $('msg').textContent = 'Deletion saved on this phone only'; }))); return li; }));
  $('copy').textContent = copied >= state.seq ? `Copied up to entry ${copied}` : `Not confirmed: ${state.seq - copied} changes only on this device`;
  $('review').hidden = !state.rv; if (state.rv) drawReview();
  const e = await navigator.storage.estimate(); $('space').textContent = core.spaceWarning(e.usage, e.quota) === 'low' ? 'Storage is nearly full. Copy your data now.' : '';
}
function drawReview() {
  const s = core.reviewSummary(state), box = $('groups'); $('rvstate').textContent = `Deletion list: ${state.rv.status}. ` + (state.rv.missing ? `Missing entries ${state.rv.missing.join(' to ')}. ` : '') + `Data reaches ${state.rv.point.at}.`;
  $('ask').hidden = state.rv.status !== 'no gap found' || !!state.rv.answer;
  box.replaceChildren(...Object.entries(s).map(([k, g]) => { const li = el('li', `${k}: ${g.count} items, ${g.from ?? '?'} to ${g.to ?? '?'} `);
    li.append(el('button', 'Accept', attempt(async () => { if (confirm('Deleted items may come back. Accept?')) await eng.acceptGroup(k, true); })), el('button', 'Delete', attempt(() => eng.deleteGroup(k)))); return li; }));
}
const saved = w => { $('msg').textContent = `Saved: ${w}`; };
$('addset').onclick = attempt(async () => { const r = { kind: 'set', name: $('ex').value, load: +$('load').value, reps: +$('reps').value }; await eng.log(r); saved(r.name); $('repeat').disabled = false; });
$('repeat').onclick = attempt(async () => { const l = [...state.recs.values()].filter(r => r.kind === 'set').sort((a, b) => b.at - a.at)[0]; if (!l) throw Error('Nothing to repeat'); await eng.log({ kind: 'set', name: l.name, load: l.load, reps: l.reps }); saved(l.name); });
$('addfood').onclick = attempt(async () => { await eng.log({ kind: 'food', name: $('food').value, kcal: +$('kcal').value }); saved($('food').value); });
$('no').onclick = attempt(() => eng.answer('no')); $('yes').onclick = attempt(() => eng.answer('yes')); $('unsure').onclick = attempt(() => eng.answer('not sure'));
const give = (name, bytes) => { const a = el('a', ''); a.href = URL.createObjectURL(new Blob([bytes])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
$('export').onclick = attempt(async () => { give(`fhq-test-${state.gen}-${state.seq}.json`, core.canon(await core.snapshot(state))); $('msg').textContent = 'File made. Not confirmed until the Mac has checked it.'; });
$('restore').onclick = attempt(async () => { const fs = []; for (const f of $('files').files) fs.push(await core.readFile(new Uint8Array(await f.arrayBuffer()), $('key').value || null)); await restore(fs); $('msg').textContent = 'Restored. Check the review below.'; });
async function restore(files, opt) { const plan = await core.planRestore(files, opt), s = await core.finishRestore(plan); await st.replaceAll(db, s); attach(s); await draw(); return { status: plan.status, loss: plan.loss, point: plan.point, missing: plan.missingDeletions }; }
// Updates: the new release is fully downloaded first, and used only when the owner taps.
if ('serviceWorker' in navigator) { const reg = await navigator.serviceWorker.register('sw.js').catch(() => null); if (reg) { const show = () => { $('update').hidden = !reg.waiting; }; show(); reg.onupdatefound = () => { reg.installing.onstatechange = show; }; $('update').onclick = () => { navigator.serviceWorker.oncontrollerchange = () => location.reload(); reg.waiting.postMessage('use'); }; } }
await draw(); $('rel').textContent = `Release ${REL}`; $('msg').textContent = 'Ready';
// Handle for the automated tests only.
window.T = { core, st, REL, readyMs: Date.now() - t0, get s() { return state; }, get e() { return eng; }, get db() { return db; }, restore, draw, async reload() { attach(await st.load(db)); await draw(); } };
