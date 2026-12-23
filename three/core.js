// THROWAWAY TEST CODE for R01. Made-up data only. Not the production app, not for real records.
// Rules follow R01_Targeted_Amendments_v2.1 sections 2 and 3. No libraries, no network.
export const FORMAT = 2, MAGIC = 'FHQTEST1\n', MIN = 60000, DAY = 86400000;
const te = new TextEncoder(), td = new TextDecoder('utf-8', { fatal: true }), C = globalThis.crypto;
export const uid = () => C.randomUUID();
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
const unhex = h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));
const sortKeys = (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(x => [x, v[x]])) : v;
export const canon = v => JSON.stringify(v, sortKeys);
export const sha = async x => hex(await C.subtle.digest('SHA-256', typeof x === 'string' ? te.encode(x) : x));
const bad = m => { throw new Error('REFUSED: ' + m); };

// ---------- state: everything is a numbered event, applied the same way in memory and on disk ----------
export const empty = () => ({ line: uid(), gen: 1, genId: uid(), seq: 0, lastAt: null, hkey: hex(C.getRandomValues(new Uint8Array(32))), logBase: 0,
  recs: new Map(), held: new Map(), dels: new Map(), decided: new Map(), files: new Set(), log: new Map(), review: new Map(), rv: null });
export const metaOf = s => ({ k: 'meta', line: s.line, gen: s.gen, genId: s.genId, seq: s.seq, lastAt: s.lastAt, hkey: s.hkey, logBase: s.logBase, files: [...s.files], rv: s.rv });
const about = (d, id) => d.added === id || d.x?.id === id || d.before.some(r => r.id === id) || (d.type === 'dismiss' && d.h.against.includes(id));
const mentions = (e, id) => e.rec?.id === id || e.id === id || e.h?.x.id === id || (e.t === 'decide' && about(e.d, id));

/** Applies one event to memory and returns the matching disk operations. */
export function apply(s, e) {
  const ops = [], put = (st, k, v) => { s[st].set(k, v); ops.push([st, k, v]); }, rm = (st, k) => { if (s[st].delete(k)) ops.push([st, k]); };
  s.seq = e.seq; s.lastAt = e.at;
  if (e.t === 'put') put('recs', e.rec.id, e.rec);
  if (e.t === 'drop') rm('recs', e.id);
  if (e.t === 'hold') put('held', e.h.key, e.h);
  if (e.t === 'unhold') rm('held', e.key);
  if (e.t === 'decide') put('decided', e.d.key, e.d);
  if (e.t === 'undecide') rm('decided', e.key);
  if (e.t === 'file') s.files.add(e.sum);
  if (e.t === 'unreview') { for (const k of e.keys) rm('review', k); if (!s.review.size) s.rv = null; }
  if (e.t === 'answer') s.rv = { ...s.rv, answer: e.answer };
  if (e.t === 'del') { put('dels', e.d.n, e.d); if (e.d.id) forget(s, e.d.id, put, rm, ops); }
  put('log', e.seq, e);
  return ops;
}
/** Removes every trace of one deleted record, including contents kept in history, decisions and the event log. */
function forget(s, id, put, rm, ops) {
  rm('recs', id); ops.push(['blobs', id]); rm('review', 'r:' + id);
  for (const [k, h] of s.held) if (h.x.id === id) rm('held', k);
  for (const [k, d] of s.decided) if (about(d, id)) rm('decided', k);
  for (const [k, v] of s.review) if ((v.h && v.h.x.id === id) || (v.d && about(v.d, id))) rm('review', k);
  for (const [n, e] of s.log) if (e.t !== 'del' && mentions(e, id)) put('log', n, { seq: e.seq, at: e.at, t: 'gone' });
}

export class Engine {
  constructor(state, persist = async () => {}, now = () => Date.now()) { this.s = state; this.persist = persist; this.now = now; this.q = Promise.resolve(); }
  /** One action at a time. Resolves only after the disk write has finished. */
  run(fn) {
    const job = this.q.then(async () => {
      if (this.broken) bad('reload needed after a failed save');
      this.ops = []; let out; try { out = await fn(); } catch (e) { if (this.ops.length) this.broken = true; throw e; }
      if (this.ops.length) try { await this.persist(this.ops, metaOf(this.s)); } catch (e) { this.broken = true; throw e; }
      return out;
    });
    this.q = job.catch(() => {}); return job;
  }
  emit(e) { this.ops.push(...apply(this.s, { ...e, seq: this.s.seq + 1, at: new Date(this.now()).toISOString() })); }
  async mac(text) {
    this.hk ??= {}; this.hk[this.s.hkey] ??= await C.subtle.importKey('raw', unhex(this.s.hkey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(await C.subtle.sign('HMAC', this.hk[this.s.hkey], te.encode(text)));
  }

  // ----- logging -----
  log(rec, bytes) { return this.run(async () => { const r = { id: uid(), at: this.now(), ...rec }; this.emit({ t: 'put', rec: r }); if (bytes) this.ops.push(['blobs', r.id, bytes]); return r.id; }); }
  logMany(list, blobs = []) { return this.run(async () => { for (const r of list) this.emit({ t: 'put', rec: r }); for (const [id, b] of blobs) this.ops.push(['blobs', id, b]); }); }

  // ----- deletion list -----
  async delEntry(x) {
    const last = Math.max(0, ...this.s.dels.size ? [[...this.s.dels.keys()].at(-1)] : []);
    const d = { n: last + 1, prev: last ? this.s.dels.get(last).sum : '', at: new Date(this.now()).toISOString(), ...x };
    d.sum = await sha(canon({ ...d, sum: undefined })); this.emit({ t: 'del', d }); return d;
  }
  async delOne(r) {
    const x = { id: r.id };
    if (r.kind === 'workout') x.h = { sid: r.srcId ? await this.mac('id|' + r.src + '|' + r.srcId) : null, src: await this.mac('src|' + r.src), typ: await this.mac('typ|' + r.typ), day: await this.mac('day|' + localDay(r)) };
    if (r.kind === 'steps') x.h = { steps: await this.mac('steps|' + r.src + '|' + r.day) };
    await this.delEntry(x);
  }
  del(id) { return this.run(() => this._del(id)); }
  async _del(id) {
    const r = this.s.recs.get(id) ?? this.s.review.get('r:' + id)?.r; if (!r) return bad('no such record');
    const all = [...this.s.recs.values(), ...[...this.s.review.values()].map(v => v.r).filter(Boolean)];
    for (const p of all.filter(p => p.parent === id)) await this.delOne(p);
    for (const l of all.filter(l => l.kind === 'link' && (l.session === id || l.workouts.includes(id)))) await this.delOne(l);
    // Earlier and rejected versions of the same workout go too, or an older backup would bring them back.
    const ds = [...this.s.decided.values(), ...[...this.s.review.values()].map(v => v.d).filter(Boolean)], kin = new Map([[id, r]]);
    for (let n = 0; n !== kin.size;) { n = kin.size; for (const d of ds) if ([...kin.keys()].some(k => about(d, k))) for (const x of [d.x, ...d.before]) if (x) kin.set(x.id, x); }
    for (const x of kin.values()) await this.delOne(x);
  }

  // ----- workout identity, Amendments 3.2 -----
  import(file) {
    return this.run(async () => {
      if (this.s.rv) bad('finish the restore review before importing');
      if (!file || !Array.isArray(file.workouts ?? []) || !Number.isFinite(file.made)) bad('not a recognised export');
      const sum = await sha(canon(file)); if (this.s.files.has(sum)) return ['FILE SKIPPED: seen before'];
      const out = [];
      for (const w of file.workouts ?? []) out.push(await this.workout({ id: uid(), kind: 'workout', srcId: null, hr: null, hrMax: null, active: null, off: 480, ...w }));
      for (const st of file.steps ?? []) out.push(await this.steps(st, file.made));
      this.emit({ t: 'file', sum }); return out;
    });
  }
  vh(x) { return this.mac('v|' + canon(VAL.map(f => x[f] ?? null))); }
  async pair(x, against) { return this.mac('p|' + await this.vh(x) + '|' + (await Promise.all(against.map(a => this.vh(a)))).sort().join()); }
  async hold(x, why, against = []) {
    if (this.s.decided.has(await this.pair(x, against))) return 'DUPLICATE: already answered';
    const key = await this.vh(x); if (this.s.held.has(key)) return 'HOLD: already waiting';
    this.emit({ t: 'hold', h: { key, x, why, against: against.map(a => a.id) } }); return 'HOLD: ' + why;
  }
  async live(x) { this.emit({ t: 'put', rec: x }); const key = await this.vh(x); if (this.s.held.has(key)) this.emit({ t: 'unhold', key }); }
  async workout(x) {
    const W = [...this.s.recs.values()].filter(r => r.kind === 'workout');
    if (!x.end || !(x.end > x.start) || x.end > this.now()) return this.hold(x, 'invalid, future or partial');            // 1
    const compare = async o => {
      if (same(o, x) || loses(o, x)) return 'DUPLICATE: no change';                                                        // 2, 3
      if (fills(o, x)) { await this.fill(o, x); return 'FILLED: blanks only'; }                                            // 4
      return this.hold(x, 'same workout, different values', [o]);                                                          // 5
    };
    const byId = x.srcId && W.find(o => o.src === x.src && o.srcId === x.srcId); if (byId) return compare(byId);
    const hits = W.filter(o => o.src === x.src && o.typ === x.typ && o.start === x.start && o.end === x.end);              // 6, 7
    if (hits.length) {
      const o = hits[0]; if (o.srcId && x.srcId) return this.hold(x, 'same times, two IDs', [o]);
      const out = await compare(o), cur = this.s.recs.get(o.id);
      if (x.srcId && !cur.srcId && !out.startsWith('HOLD')) this.emit({ t: 'put', rec: { ...cur, srcId: x.srcId } });
      return out;
    }
    if (await this.maybeDeleted(x)) return this.hold(x, 'possible deleted item');                                          // 8
    const ov = W.filter(o => overlap(o, x)); if (ov.length) return this.hold(x, 'overlaps another workout', ov);           // 9
    await this.live(x);                                                                                                   // 10
    return 'NEW' + (W.some(o => o.typ === x.typ && localDay(o) === localDay(x)) ? ', flagged: same type, same day' : '');
  }
  async maybeDeleted(x) {
    const marks = [...this.s.dels.values()].map(d => d.h).filter(h => h?.day); if (!marks.length) return false;
    const sid = x.srcId && await this.mac('id|' + x.src + '|' + x.srcId), d = localDay(x);
    const days = await Promise.all([-1, 0, 1].map(k => this.mac('day|' + shiftDay(d, k))));
    return marks.some(h => (sid && h.sid === sid) || days.includes(h.day));
  }
  async fill(o, x) {
    const n = { ...o }; for (const f of VAL) if (n[f] == null) n[f] = x[f] ?? null;
    this.emit({ t: 'put', rec: n }); this.emit({ t: 'decide', d: { key: 'fill:' + uid(), type: 'fill', before: [o], added: n.id, x } });
  }
  accept(key, replace = []) {
    return this.run(async () => {
      const h = this.s.held.get(key); if (!h) return bad('nothing waiting under that key'); const x = h.x;
      if (x.kind === 'steps') { const o = this.s.recs.get(stepId(x)); this.emit({ t: 'unhold', key }); this.emit({ t: 'put', rec: { ...x, id: o?.id ?? stepId(x), readings: [...(o?.readings ?? []), { total: x.total, made: x.made }] } }); return 'ACCEPTED'; }
      if (x.kind !== 'workout') { this.emit({ t: 'unhold', key }); this.emit({ t: 'put', rec: x }); return 'ACCEPTED'; }
      if (!x.end || x.end <= x.start || x.end > this.now()) return 'REFUSED: incomplete';
      const W = [...this.s.recs.values()].filter(r => r.kind === 'workout' && !replace.includes(r.id));
      if (W.some(o => overlap(o, x) || (x.srcId && o.src === x.src && o.srcId === x.srcId))) return 'REFUSED: choose which one to keep';
      const before = replace.map(id => this.s.recs.get(id)).filter(Boolean);
      this.emit({ t: 'unhold', key }); for (const r of before) this.emit({ t: 'drop', id: r.id });
      this.emit({ t: 'put', rec: x });
      const keys = before.length ? await Promise.all(before.map(r => this.pair(r, [x]))) : ['accept:' + uid()];
      for (const k of keys) this.emit({ t: 'decide', d: { key: k, type: 'accept', before, added: x.id, x, h } });
      return 'ACCEPTED';
    });
  }
  dismiss(key) {
    return this.run(async () => { const h = this.s.held.get(key); const ag = h.against.map(id => this.s.recs.get(id)).filter(Boolean);
      this.emit({ t: 'unhold', key }); this.emit({ t: 'decide', d: { key: await this.pair(h.x, ag), type: 'dismiss', before: [], added: null, x: h.x, h } }); return 'DISMISSED'; });
  }
  undo(key) {
    return this.run(async () => {
      const d = this.s.decided.get(key); if (!d) return bad('no such decision');
      for (const [k, o] of [...this.s.decided]) if (k === key || (d.type === 'accept' && o.type === 'accept' && o.added === d.added)) this.emit({ t: 'undecide', key: k });
      if (d.type === 'accept') this.emit({ t: 'drop', id: d.added });
      for (const r of d.before) this.emit({ t: 'put', rec: r });
      if (d.h) this.emit({ t: 'hold', h: d.h }); else if (d.type === 'fill') this.emit({ t: 'hold', h: { key: await this.vh(d.x), x: d.x, why: 'fill undone', against: d.before.map(r => r.id) } });
    });
  }
  async steps(st, made) {
    const x = { kind: 'steps', src: st.src, day: st.day, zone: st.zone ?? 'Asia/Manila', total: st.total, made }, id = stepId(x), o = this.s.recs.get(id);
    const key = await this.mac('s|' + canon([x.src, x.day, x.total])), [d0, d1] = dayBounds(x.day, x.zone);
    const hold = why => { if (this.s.held.has(key)) return 'HOLD: already waiting'; this.emit({ t: 'hold', h: { key, x: { ...x, id }, why, against: [] } }); return 'HOLD: ' + why; };
    if (!Number.isInteger(x.total) || x.total < 0 || d0 > this.now()) return hold('invalid or future');
    const mk = await this.mac('steps|' + x.src + '|' + x.day); if ([...this.s.dels.values()].some(d => d.h?.steps === mk)) return hold('possible deleted item');
    const rd = { total: x.total, made };
    if (!o) { this.emit({ t: 'put', rec: { ...x, id, readings: [rd] } }); return 'NEW'; }
    if (o.readings.some(r => r.total === rd.total && r.made === rd.made)) return 'DUPLICATE: no change';
    const readings = [...o.readings, rd];
    if (made <= o.made) { this.emit({ t: 'put', rec: { ...o, readings } }); return 'OLDER READING: kept in history'; }
    if (made <= d1 + 2 * DAY) { this.emit({ t: 'put', rec: { ...o, total: x.total, made, readings } }); return 'UPDATED: provisional'; }
    if (Math.abs(x.total - o.total) <= 0.01 * o.total) { this.emit({ t: 'put', rec: { ...o, readings } }); return 'WITHIN 1%: kept'; }
    return hold('closed day changed by more than 1%');
  }

  // ----- linking: always the owner's tap -----
  link(session, workouts) { return this.run(async () => { const r = { id: uid(), kind: 'link', session, workouts }; this.emit({ t: 'put', rec: r }); return r.id; }); }
  unlink(id) { return this.run(async () => this.emit({ t: 'drop', id })); }

  // ----- review after a restore -----
  answer(a) { return this.run(async () => { this.emit({ t: 'answer', answer: a }); if (a === 'no' && this.s.rv.status === 'no gap found') await this._take([...this.s.review.keys()]); }); }
  acceptGroup(kind, sure) { return this.run(async () => { if (!sure) bad('needs the clear warning to be confirmed'); await this._take([...this.s.review].filter(([, v]) => kind === 'all' || v.kind === kind).map(([k]) => k)); }); }
  deleteGroup(kind) { return this.run(async () => { for (const [k, v] of [...this.s.review]) if (v.kind === kind) { if (v.r && this.s.review.has(k)) await this._del(v.r.id); else if (this.s.review.has(k)) this.emit({ t: 'unreview', keys: [k] }); } if (!this.s.review.size && this.s.rv) this.emit({ t: 'unreview', keys: [] }); }); }
  async _take(keys) {
    for (const k of keys) { const v = this.s.review.get(k);
      if (v.h) this.emit({ t: 'hold', h: v.h }); if (v.d) this.emit({ t: 'decide', d: v.d });
      if (v.r) { const ov = v.r.kind === 'workout' ? [...this.s.recs.values()].filter(o => o.kind === 'workout' && overlap(o, v.r)) : [];
        if (ov.length) await this.hold(v.r, 'overlaps another workout', ov); else this.emit({ t: 'put', rec: v.r }); } }
    this.emit({ t: 'unreview', keys });
  }

  // ----- old devices and late lists -----
  /** Applies deletions from another valid list of the same installation. */
  adoptList(p) {
    return this.run(async () => { if (p.line !== this.s.line) bad('another installation'); await checkChain(p.list);
      const mine = new Set([...this.s.dels.values()].map(d => d.id)); let n = 0;
      for (const d of p.list) if (d.id && !mine.has(d.id)) { await this.delEntry({ id: d.id, ...(d.h ? { h: d.h } : {}) }); n++; }
      return n; });
  }
  /** Entries sent by a device that is on an older generation. Nothing is accepted without review. */
  receiveOld(p) {
    return this.run(async () => { if (p.line !== this.s.line) bad('another installation'); if (p.genId === this.s.genId) bad('same generation: use normal change files');
      const gone = new Set([...this.s.dels.values()].map(d => d.id)), out = { held: 0, known: 0, deleted: 0 };
      for (const e of p.events) if (e.t === 'put') {
        if (gone.has(e.rec.id)) out.deleted++; else if (canon(this.s.recs.get(e.rec.id) ?? null) === canon(e.rec)) out.known++;
        else { const key = 'old:' + await this.mac(canon(e.rec)); if (!this.s.held.has(key)) this.emit({ t: 'hold', h: { key, x: e.rec, why: 'from an old device', against: [] } }); out.held++; } }
      return out; });
  }
}
const VAL = ['src', 'srcId', 'typ', 'start', 'end', 'hr', 'hrMax', 'active'], CMP = VAL.slice(2);
const same = (a, b) => CMP.every(f => (a[f] ?? null) === (b[f] ?? null));
const fills = (o, n) => CMP.every(f => o[f] == null || o[f] === n[f]);
const loses = (o, n) => CMP.every(f => n[f] == null || o[f] === n[f]);
export const overlap = (a, b) => Math.min(a.end, b.end) - Math.max(a.start, b.start) > 0;
export const localDay = r => new Date(r.start + (r.off ?? 0) * MIN).toISOString().slice(0, 10);
export const shiftDay = (d, k) => new Date(Date.parse(d) + k * DAY).toISOString().slice(0, 10);
const stepId = x => 'steps|' + x.src + '|' + x.day;
const fmt = {};
function offsetAt(t, zone) {
  fmt[zone] ??= new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(fmt[zone].formatToParts(t).map(x => [x.type, x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}
/** True start and end of a calendar day in a zone, so clock-change days are 23 or 25 hours. */
export function dayBounds(day, zone) { return [day, shiftDay(day, 1)].map(d => { const g = Date.parse(d); let t = g - offsetAt(g, zone); return g - offsetAt(t, zone); }); }

/** Only accepted records count. Review, held and hidden items never do. */
export function totals(s) {
  const t = { sets: 0, volume: 0, kcal: 0, workouts: 0, minutes: 0, steps: 0, photos: 0 };
  for (const r of s.recs.values()) {
    if (r.kind === 'set') { t.sets++; t.volume += r.load * r.reps; } if (r.kind === 'food') t.kcal += r.kcal;
    if (r.kind === 'workout') { t.workouts++; t.minutes += (r.end - r.start) / MIN; } if (r.kind === 'steps') t.steps += r.total; if (r.kind === 'photo') t.photos++;
  } return t;
}

// ---------- recovery files ----------
const stamp = async p => ({ ...p, sum: await sha(canon(p)) });
const head = (s, type) => ({ type, format: FORMAT, line: s.line, gen: s.gen, genId: s.genId, delN: [...s.dels.keys()].at(-1) ?? 0, lastAt: s.lastAt });
export const snapshot = s => stamp({ ...head(s, 'snapshot'), seq: s.seq, counts: { recs: s.recs.size, held: s.held.size, dels: s.dels.size, review: s.review.size }, hkey: s.hkey,
  recs: [...s.recs.values()], held: [...s.held.values()], decided: [...s.decided.values()], dels: [...s.dels.values()], files: [...s.files], review: [...s.review], rv: s.rv });
export const changes = (s, from) => { if (from < s.logBase) bad('those changes are only in a snapshot'); const ev = [...s.log.values()].filter(e => e.seq > from).sort((a, b) => a.seq - b.seq); return stamp({ ...head(s, 'changes'), from: from + 1, to: s.seq, events: ev }); };
export const delList = s => stamp({ ...head(s, 'deletions'), seq: s.seq, list: [...s.dels.values()] });
export async function checkChain(list) {
  let prev = '', n = 0;
  for (const d of list) { if (d.n <= n || d.prev !== prev || (d.n !== n + 1 && d.gap?.[0] !== n + 1) || d.sum !== await sha(canon({ ...d, sum: undefined }))) bad('deletion list is damaged'); prev = d.sum; n = d.n; }
  return n;
}

// ---------- encryption stand-in: browser built-ins only (X25519, HKDF, AES-256-GCM). The design proposes the age format instead. ----------
const PK8 = unhex('302e020100300506032b656e04220420'), B32 = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789';
const X = { name: 'X25519' };
export async function newKey() {
  const kp = await C.subtle.generateKey(X, true, ['deriveBits']);
  return { pub: hex(await C.subtle.exportKey('raw', kp.publicKey)), secret: await toPaper(new Uint8Array(await C.subtle.exportKey('pkcs8', kp.privateKey)).slice(-32)) };
}
async function toPaper(b) { const all = new Uint8Array([...b, ...unhex((await sha(b)).slice(0, 6))]); let bits = '', o = ''; for (const x of all) bits += x.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) o += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return o.match(/.{1,4}/g).join('-'); }
async function fromPaper(t) {
  const c = t.toUpperCase().replace(/[\s-]/g, ''); if (c.length !== 56 || [...c].some(x => !B32.includes(x))) bad('recovery key is mistyped');
  const bits = [...c].map(x => B32.indexOf(x).toString(2).padStart(5, '0')).join(''), all = Uint8Array.from(bits.slice(0, 280).match(/.{8}/g), x => parseInt(x, 2));
  const k = all.slice(0, 32); if ((await sha(k)).slice(0, 6) !== hex(all.slice(32))) bad('recovery key is mistyped'); return k;
}
async function kek(priv, pubRaw, eph) {
  const bits = await C.subtle.deriveBits({ name: 'X25519', public: await C.subtle.importKey('raw', pubRaw, X, false, []) }, priv, 256);
  return C.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: eph, info: te.encode('fhq-test') }, await C.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const Z = new Uint8Array(12);
export async function seal(payload, pubs) {
  const file = C.getRandomValues(new Uint8Array(32)), eph = await C.subtle.generateKey(X, true, ['deriveBits']), ephRaw = new Uint8Array(await C.subtle.exportKey('raw', eph.publicKey)), slots = [];
  for (const p of pubs) slots.push(hex(await C.subtle.encrypt({ name: 'AES-GCM', iv: Z }, await kek(eph.privateKey, unhex(p), ephRaw), file)));
  const h = te.encode(MAGIC + JSON.stringify({ eph: hex(ephRaw), slots }) + '\n');
  const body = await C.subtle.encrypt({ name: 'AES-GCM', iv: Z, additionalData: h }, await C.subtle.importKey('raw', file, 'AES-GCM', false, ['encrypt']), te.encode(canon(payload)));
  const out = new Uint8Array(h.length + body.byteLength); out.set(h); out.set(new Uint8Array(body), h.length); return out;
}
/** Reads a plain or encrypted file. Any doubt refuses the file, before anything stored is touched. */
export async function readFile(bytes, secret) {
  let text; const m = te.encode(MAGIC);
  if (m.every((b, i) => bytes[i] === b)) {
    if (!secret) bad('this file needs a key'); const nl = bytes.indexOf(10, m.length); let hd; try { hd = JSON.parse(td.decode(bytes.slice(m.length, nl))); } catch { bad('file is damaged'); }
    const priv = await C.subtle.importKey('pkcs8', new Uint8Array([...PK8, ...await fromPaper(secret)]), X, false, ['deriveBits']), k = await kek(priv, unhex(hd.eph), unhex(hd.eph)); let file;
    for (const s of hd.slots) try { file = await C.subtle.decrypt({ name: 'AES-GCM', iv: Z }, k, unhex(s)); break; } catch {}
    if (!file) bad('wrong key');
    try { text = td.decode(await C.subtle.decrypt({ name: 'AES-GCM', iv: Z, additionalData: bytes.slice(0, nl + 1) }, await C.subtle.importKey('raw', file, 'AES-GCM', false, ['decrypt']), bytes.slice(nl + 1))); } catch { bad('file is damaged or cut off'); }
  } else try { text = td.decode(bytes); } catch { bad('not readable'); }
  let p; try { p = JSON.parse(text); } catch { bad('file is damaged or cut off'); }
  const { sum, ...rest } = p; if (!['snapshot', 'changes', 'deletions', 'receipt', 'photos'].includes(p.type)) bad('unknown file type');
  if (p.format > FORMAT) bad('made by a newer version of the app'); if (sum !== await sha(canon(rest))) bad('checksum does not match');
  if (p.type === 'snapshot' && (p.recs.length !== p.counts.recs || p.dels.length !== p.counts.dels)) bad('record counts do not match');
  return p.format === 1 ? upgrade(rest) : rest;
}
/** Format 1 stored "weight" instead of "load" and had no review section. */
const upgrade = p => ({ ...p, format: 2, review: p.review ?? [], rv: p.rv ?? null, recs: p.recs?.map(({ weight, ...r }) => weight === undefined ? r : { ...r, load: weight }) });

// ---------- restore, Amendments 2.3 ----------
export async function planRestore(files, { phoneList = null, listProblem = null } = {}) {
  const all = [...files, ...(phoneList ? [phoneList] : [])];
  if (new Set(all.map(p => p.line)).size > 1) bad('files come from different installations');
  const snaps = files.filter(p => p.type === 'snapshot').sort((a, b) => b.gen - a.gen || b.seq - a.seq), sn = snaps[0]; if (!sn) bad('no usable snapshot');
  if (all.some(p => p.gen === sn.gen && p.genId !== sn.genId)) bad('two different copies claim the same generation');
  const s = { ...empty(), line: sn.line, gen: sn.gen, genId: sn.genId, seq: sn.seq, lastAt: sn.lastAt, hkey: sn.hkey, logBase: sn.seq, files: new Set(sn.files), rv: sn.rv };
  for (const r of sn.recs) s.recs.set(r.id, r); for (const h of sn.held) s.held.set(h.key, h); for (const d of sn.decided) s.decided.set(d.key, d); for (const d of sn.dels) s.dels.set(d.n, d); for (const [k, v] of sn.review) s.review.set(k, v);
  await checkChain(sn.dels);
  for (const c of files.filter(p => p.type === 'changes' && p.genId === sn.genId).sort((a, b) => a.from - b.from || a.to - b.to)) {
    if (c.to <= s.seq) continue; if (c.from > s.seq + 1) break;                                      // a gap stops here and is reported
    for (const e of c.events) if (e.seq > s.seq) { if (e.seq !== s.seq + 1) bad('change file has a hole'); apply(s, e); }
  }
  const newest = Math.max(...all.map(p => p.gen)), later = newest > sn.gen;
  const seenSeq = Math.max(s.seq, ...all.filter(p => p.genId === sn.genId).map(p => p.to ?? p.seq)), seenDel = Math.max(...s.dels.size ? s.dels.keys() : [0], ...all.map(p => p.delN ?? 0));
  const lists = []; for (const p of all.filter(p => p.type === 'deletions')) try { await checkChain(p.list); lists.push(p); } catch { listProblem ??= 'damaged'; }
  lists.sort((a, b) => b.list.length - a.list.length); let best = [...s.dels.values()]; const top = lists[0];
  if (top) { const n = Math.min(best.length, top.list.length); if (n && best[n - 1].sum !== top.list[n - 1].sum) listProblem = 'damaged'; else if (top.list.length > best.length) best = top.list; }
  else listProblem ??= 'missing';
  await checkChain(best); const reached = best.at(-1)?.n ?? 0;
  const status = top && reached < seenDel ? 'outdated' : listProblem && !(phoneList && top === phoneList) ? listProblem : phoneList && lists.includes(phoneList) && phoneList.delN === reached && phoneList.genId === sn.genId ? 'confirmed' : 'no gap found';
  for (const d of best) if (!s.dels.has(d.n)) apply(s, { seq: s.seq, at: s.lastAt, t: 'del', d });      // deletions first, before anything can be shown
  for (const d of best) if (d.id) forget(s, d.id, (st, k, v) => s[st].set(k, v), (st, k) => s[st].delete(k), []);
  return { state: s, status, reached, seenDel, missingDeletions: reached < seenDel ? [reached + 1, seenDel] : null, laterGeneration: later,
    point: { seq: s.seq, at: s.lastAt }, loss: later ? 'unknown, and a newer restore exists' : seenSeq > s.seq ? `at least ${seenSeq - s.seq}` : 'unknown' };
}
/** Turns a plan into the new starting state: new generation, and everything in review unless deletions are confirmed. */
export async function finishRestore(plan) {
  const s = plan.state, rv = s.review; s.gen = s.gen + 1; s.genId = uid(); s.log = new Map(); s.logBase = s.seq;
  if (plan.missingDeletions) { const last = [...s.dels.values()].at(-1), d = { n: plan.seenDel, prev: last?.sum ?? '', gap: plan.missingDeletions }; d.sum = await sha(canon(d)); s.dels.set(d.n, d); }
  if (plan.status !== 'confirmed') {
    for (const r of s.recs.values()) rv.set('r:' + r.id, { kind: r.kind, r }); for (const h of s.held.values()) rv.set('h:' + h.key, { kind: h.x.kind, h }); for (const d of s.decided.values()) rv.set('d:' + d.key, { kind: 'workout', d });
    s.recs = new Map(); s.held = new Map(); s.decided = new Map();
  }
  s.rv = rv.size ? { status: plan.status === 'confirmed' && s.rv ? s.rv.status : plan.status, missing: plan.missingDeletions, point: plan.point, answer: null } : null;
  return s;
}
/** What the review screen may show before anything is opened: counts and dates by category, never contents. */
export function reviewSummary(s) {
  const o = {}; for (const v of s.review.values()) { const g = o[v.kind] ??= { count: 0, held: 0, from: null, to: null }; if (v.h) g.held++; if (!v.r) continue; g.count++;
    const d = v.r.day ?? new Date(v.r.start ?? v.r.at ?? 0).toISOString().slice(0, 10); if (!g.from || d < g.from) g.from = d; if (!g.to || d > g.to) g.to = d; } return o;
}

// ---------- fitness cases ----------
/** Small reader for Apple's XML export layout. Top-level workout totals only; nested ones are listed, never added. */
export function readXML(xml) {
  const out = { workouts: [], steps: [] }, stack = []; let w = null;
  const when = t => { const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-])(\d\d)(\d\d)$/.exec(t ?? ''); return m ? { t: Date.parse(`${m[1]}T${m[2]}${m[3]}${m[4]}:${m[5]}`), off: (m[3] === '-' ? -1 : 1) * (+m[4] * 60 + +m[5]) } : null; };
  for (const [, close, name, attrs, self] of xml.matchAll(/<(\/?)([A-Za-z]+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>/g)) {
    if (close) { if (stack.pop() !== name) bad('XML is damaged'); if (name === 'Workout') { out.workouts.push(w); w = null; } continue; }
    const a = Object.fromEntries([...attrs.matchAll(/([\w:]+)="([^"]*)"/g)].map(m => [m[1], m[2].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')]));
    if (name === 'Workout') { const s = when(a.startDate), e = when(a.endDate); w = { src: a.sourceName, typ: /Strength/.test(a.workoutActivityType) ? 'strength' : a.workoutActivityType.replace('HKWorkoutActivityType', '').toLowerCase(), start: s?.t, end: e?.t ?? null, off: s?.off, active: a.duration ? Math.round(a.duration * (a.durationUnit === 'min' ? 60 : 1)) * 1000 : null, hr: null, hrMax: null, steps: null, nested: [] }; if (self) { out.workouts.push(w); w = null; } }
    if (name === 'WorkoutActivity' && w) w.nested.push({});
    if (name === 'WorkoutStatistics' && w) { const dst = stack.at(-1) === 'Workout' ? w : w.nested.at(-1); if (/HeartRate$/.test(a.type)) { dst.hr = +a.average; dst.hrMax = +a.maximum; } if (/StepCount$/.test(a.type)) dst.steps = +a.sum; }
    if (name === 'Record' && /StepCount$/.test(a.type)) { const s = when(a.startDate), e = when(a.endDate); out.steps.push({ src: a.sourceName, start: s.t, end: e.t, off: s.off, n: +a.value }); }
    if (!self) stack.push(name);
  }
  if (stack.length) bad('XML is cut off'); return out;
}
/** Steps per source and local day. A sample across midnight is split by time. Sources are never added together. */
export function stepsBySource(samples) {
  const o = {}; for (const r of samples) { const d = localDay(r), cut = Date.parse(shiftDay(d, 1)) - r.off * MIN, part = r.end > cut ? (cut - r.start) / (r.end - r.start) : 1, a = Math.round(r.n * part);
    const add = (k, n) => { if (n) o[r.src + '|' + k] = (o[r.src + '|' + k] ?? 0) + n; }; add(d, a); add(shiftDay(d, 1), r.n - a); } return o;
}
/** Suggests a link. Never makes one. */
export function suggest(session, workouts) {
  const near = workouts.filter(w => overlap(session, w)), fit = near.filter(w => w.typ === 'strength'), len = session.end - session.start;
  const ov = ws => ws.reduce((t, w) => t + Math.min(session.end, w.end) - Math.max(session.start, w.start), 0), share = ws => [ov(ws) / len, ov(ws) / ws.reduce((t, w) => t + w.end - w.start, 0)];
  if (!fit.length) return { result: 'none' }; const [a, b] = share(fit), ids = fit.map(w => w.id);
  if (a >= .7 && b >= .7) { const rival = near.some(w => w.typ !== 'strength' && share([w])[0] >= .5); return { result: rival ? 'ask' : 'suggest', ids }; }
  return a >= .7 ? { result: 'ask', why: 'duration', ids } : { result: 'none' };
}

export const receipt = (p, at) => stamp({ type: 'receipt', format: FORMAT, line: p.line, gen: p.gen, genId: p.genId, seq: p.to ?? p.seq, delN: p.delN, at });
/** Photos travel in their own files, each with its checksum. */
export async function photoPack(s, items) {
  const b64 = b => { let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(t); };
  const list = []; for (const [id, b] of items) list.push({ id, sha: await sha(b), b64: b64(b) }); return stamp({ ...head(s, 'photos'), list });
}
/** Gives back only photos whose record still exists and whose bytes match. */
export async function unpackPhotos(s, p) {
  const out = []; for (const x of p.list) { const r = s.recs.get(x.id) ?? s.review.get('r:' + x.id)?.r; if (!r) continue; const b = Uint8Array.from(atob(x.b64), c => c.charCodeAt(0)); if (await sha(b) !== r.sha) bad('photo does not match'); out.push([x.id, b]); } return out;
}
export const missingPhotos = (s, have) => { const h = new Set(have); return [...s.recs.values(), ...[...s.review.values()].map(v => v.r)].filter(r => r?.kind === 'photo' && !h.has(r.id)).map(r => r.id); };
export const spaceWarning = (used, quota, need = 0) => quota - used < Math.max(200e6, 3 * need) ? 'low' : 'ok';
